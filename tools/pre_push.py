"""Local pre-push gate: scoped verification plus tests for what this push carries.

Run automatically by .git/hooks/pre-push (bypass with `git push --no-verify`).
Only stdlib is used (json, os, pathlib, shutil, subprocess, sys).

Fail-fast order:
  1. git diff --check over the pushed range
  2. python tools/verify.py --changed over the exact pushed files
  3. npm typecheck/build/test per changed workspace; e2e only if e2e changed
  4. only the unittest modules that cover changed tool sources
  5. gradlew detekt + tests covering changed Kotlin files per changed API
     (full :check incl. coverage stays with CI)

Changed means pushed by this push (from the hook's ref range), so an Times
Up-only push never pays for baseball's browser suite. When the range cannot be
determined (deleted refs, no upstream), it falls back to working-tree files.
"""

from __future__ import annotations

import json
import os
import pathlib
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor, as_completed

ROOT = pathlib.Path(__file__).resolve().parent.parent
ZERO = "0" * 40


def run(argv: list[str], cwd: pathlib.Path, env: dict[str, str] | None = None) -> int:
    """Run argv, streaming output, returning the exit code."""
    resolved = shutil.which(argv[0])
    if resolved is None:
        print(f"pre-push: {argv[0]} not on PATH, cannot gate on it")
        return 1
    merged = os.environ.copy()
    if env:
        merged.update(env)
    proc = subprocess.run([resolved, *argv[1:]], cwd=cwd, env=merged, check=False)
    return proc.returncode


# Bounded concurrency for independent gate steps: gradle/npm steps are
# CPU+IO heavy, and unbounded parallelism thrashes this box (and was the
# practical cause of multi-10-minute pushes timing out interactive sessions).
PARALLEL_WORKERS = 4

# Sentinel exit for steps skipped after a failure: distinct from any real
# failure code so a skip can never be reported as the failing gate.
SKIPPED_EXIT = -1

Step = tuple[str, list[str], pathlib.Path, dict[str, str] | None]
StepRunner = Callable[[list[str], pathlib.Path, dict[str, str] | None], int]


def _run_timed(
    label: str,
    argv: list[str],
    cwd: pathlib.Path,
    env: dict[str, str] | None,
    runner: StepRunner,
    failed: threading.Event,
) -> tuple[int, float]:
    """Run one step, printing its label up front and its duration after.

    A step that starts after a failure was observed never invokes the
    runner: the shared event is set by the failing worker itself, before
    it can pick up the next task, so pending steps reliably skip.
    """
    if failed.is_set():
        return SKIPPED_EXIT, 0.0
    print(f"pre-push: {label}", flush=True)
    started = time.monotonic()
    rc = runner(argv, cwd, env)
    if rc != 0:
        failed.set()
    elapsed = time.monotonic() - started
    print(f"pre-push: {label} ({elapsed:.1f}s, exit {rc})", flush=True)
    return rc, elapsed


def run_steps_parallel(
    steps: list[Step], runner: StepRunner = run, workers: int = PARALLEL_WORKERS
) -> str | None:
    """Run independent steps concurrently; return the first failing label in step order.

    Pending steps are cancelled once a failure is observed; steps already
    running drain to completion before reporting, so the first failing
    label in step order is accurate even when a later step fails first.
    Returns None when every step passes.
    """
    if not steps:
        return None
    results: dict[int, int] = {}
    durations: dict[int, float] = {}
    failed = threading.Event()
    with ThreadPoolExecutor(max_workers=max(1, workers)) as pool:
        futures = {
            pool.submit(_run_timed, label, argv, cwd, env, runner, failed): idx
            for idx, (label, argv, cwd, env) in enumerate(steps)
        }
        # Drain every future before reporting: a later step can fail (and a
        # sibling skip) before an earlier slow failure lands, and only the
        # drained set makes first-in-step-order selection truthful. The pool
        # shutdown on exit waits for running steps either way.
        for future in as_completed(futures):
            idx = futures[future]
            if future.cancelled():
                results[idx] = SKIPPED_EXIT
                continue
            rc, elapsed = future.result()
            results[idx] = rc
            if rc >= 0:
                durations[idx] = elapsed
            if rc > 0:
                for pending in futures:
                    pending.cancel()
    if durations:
        print("pre-push: parallel steps fastest first:")
        for idx in sorted(durations, key=lambda i: durations[i]):
            print(f"pre-push:   {steps[idx][0]} ({durations[idx]:.1f}s)")
    for idx in sorted(results):
        if results[idx] > 0:
            return steps[idx][0]
    return None


def ref_range() -> list[tuple[str, str]]:
    """(local_sha, remote_sha) pairs from the hook's stdin, if any."""
    pairs: list[tuple[str, str]] = []
    if sys.stdin.isatty():
        return pairs
    for line in sys.stdin.read().splitlines():
        parts = line.split()
        if len(parts) == 4:
            pairs.append((parts[1], parts[3]))
    return pairs


def merge_base(a: str, b: str) -> str | None:
    proc = subprocess.run(
        ["git", "merge-base", a, b],
        cwd=ROOT,
        check=False,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    return (proc.stdout or "").strip() or None if proc.returncode == 0 else None


def push_ranges() -> list[tuple[str, str]]:
    """(base, tip) pairs this push carries, from the hook's stdin."""
    ranges: list[tuple[str, str]] = []
    for local, remote in ref_range():
        if local == ZERO:
            continue  # deleted ref: nothing to test
        if remote == ZERO:
            # New branch: diff against the integration line merges target.
            base = None
            for candidate in ("origin/develop", "origin/main", "origin/master"):
                base = merge_base(local, candidate)
                if base:
                    break
            if base:
                ranges.append((base, local))
        else:
            ranges.append((remote, local))
    return ranges


def collect_names(args: list[str], into: set[str]) -> None:
    proc = subprocess.run(
        ["git", *args],
        cwd=ROOT,
        check=False,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    if proc.returncode == 0:
        into.update((proc.stdout or "").split())


def changed_files(ranges: list[tuple[str, str]]) -> list[str]:
    """Files the push carries, falling back to working-tree files."""
    names: set[str] = set()
    for base, tip in ranges:
        collect_names(["diff", "--name-only", f"{base}..{tip}", "--"], names)
    if not ranges:
        for args in (
            ["diff", "--name-only", "--"],
            ["diff", "--name-only", "--cached", "--"],
            ["ls-files", "--others", "--exclude-standard"],
        ):
            collect_names(args, names)
    return sorted(names)


def workspace_of(path: str) -> tuple[str, pathlib.Path] | None:
    """(npm name, dir) of the nearest ancestor holding a package.json, if any."""
    candidate = (ROOT / path).parent
    while candidate != ROOT and ROOT in candidate.parents:
        manifest = candidate / "package.json"
        if manifest.is_file():
            try:
                name = json.loads(manifest.read_text(encoding="utf-8")).get("name")
            except (OSError, ValueError):
                name = None
            if isinstance(name, str) and name:
                return name, candidate
            return candidate.name, candidate
        candidate = candidate.parent
    return None


def all_workspaces() -> dict[str, tuple[pathlib.Path, set[str]]]:
    """Every npm workspace under apps/, with its direct workspace dependencies."""
    found: dict[str, tuple[pathlib.Path, set[str]]] = {}
    for manifest in sorted(ROOT.glob("apps/**/package.json")):
        parts = set(manifest.relative_to(ROOT).parts)
        if parts & {"node_modules", "dist", "build"}:
            continue
        try:
            data = json.loads(manifest.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        name = data.get("name")
        if not isinstance(name, str) or not name:
            continue
        deps: set[str] = set()
        for field in ("dependencies", "devDependencies", "peerDependencies"):
            values = data.get(field)
            if isinstance(values, dict):
                deps.update(key for key in values if isinstance(key, str))
        found[name] = (manifest.parent, deps)
    return found


def affected_workspaces(changed_names: list[str]) -> dict[str, pathlib.Path]:
    """Changed workspaces plus every workspace that depends on them."""
    catalog = all_workspaces()
    seeds: set[str] = set()
    for name in changed_names:
        found = workspace_of(name)
        if found is not None:
            seeds.add(found[0])
    if "package.json" in changed_names or "package-lock.json" in changed_names:
        seeds.update(catalog)

    result: dict[str, pathlib.Path] = {}
    queue = sorted(seeds)
    while queue:
        name = queue.pop(0)
        if name in result:
            continue
        entry = catalog.get(name)
        if entry is None:
            continue
        result[name] = entry[0]
        for candidate, (_, deps) in catalog.items():
            if name in deps and candidate not in result:
                queue.append(candidate)
    return result


def ordered_workspaces(names: set[str]) -> list[str]:
    """Workspace names with dependencies before the workspaces that consume them."""
    catalog = all_workspaces()
    ordered: list[str] = []
    visiting: set[str] = set()
    visited: set[str] = set()

    def visit(name: str) -> None:
        if name in visited or name in visiting:
            return
        visiting.add(name)
        deps = catalog.get(name, (None, set()))[1]
        for dep in sorted(deps):
            if dep in names:
                visit(dep)
        visiting.discard(name)
        visited.add(name)
        ordered.append(name)

    for name in sorted(names):
        visit(name)
    return ordered


def all_tool_test_modules() -> list[str]:
    return sorted(
        path.relative_to(ROOT).with_suffix("").as_posix().replace("/", ".")
        for path in ROOT.glob("tools/*_test.py")
    )


def tool_test_modules(files: list[str]) -> list[str]:
    """Unittest modules that cover changed tool sources.

    The tools are stdlib-only, so an npm dependency change does not affect
    them. A tool source is covered by its `<stem>_test.py` companion or by any
    test module that imports it. If a changed tool has no discoverable test,
    fall back to the full suite rather than silently skipping it.
    """
    all_modules = all_tool_test_modules()
    modules: set[str] = set()
    for name in files:
        if not name.startswith("tools/") or not name.endswith(".py"):
            continue
        path = ROOT / name
        if name.endswith("_test.py"):
            modules.add(name[:-3].replace("/", "."))
            continue
        module = path.relative_to(ROOT).with_suffix("").as_posix().replace("/", ".")
        cover: set[str] = set()
        companion = path.with_name(f"{path.stem}_test.py")
        if companion.is_file():
            cover.add(
                companion.relative_to(ROOT).with_suffix("").as_posix().replace("/", ".")
            )
        for candidate in all_modules:
            full = (ROOT / candidate.replace(".", "/")).with_suffix(".py")
            if not full.is_file():
                continue
            text = full.read_text(encoding="utf-8", errors="replace")
            escaped = re.escape(module)
            pattern = rf"(?:from\s+{escaped}\s+import|import\s+{escaped}\b)"
            if re.search(pattern, text):
                cover.add(candidate)
        if not cover:
            return all_modules
        modules.update(cover)
    return sorted(modules)


def build_inputs_changed(files: list[str]) -> bool:
    """Root build inputs that validate app catalogs and every Gradle module."""
    roots = {
        "apps.json",
        "build.gradle.kts",
        "settings.gradle.kts",
        "gradlew",
        "gradlew.bat",
        "package.json",
        "package-lock.json",
    }
    return any(
        name in roots or name.startswith(("buildSrc/", "gradle/")) for name in files
    )


def api_services_for_files(files: list[str]) -> list[str]:
    """Gradle module names whose apps/<app>/api tree changed."""
    try:
        catalog = json.loads((ROOT / "apps.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return []
    jars = catalog.get("apiJars")
    if not isinstance(jars, dict):
        return []
    services: set[str] = set()
    for service, jar in jars.items():
        if not isinstance(service, str) or not isinstance(jar, str):
            continue
        prefix = jar.split("/build/", 1)[0] + "/"
        if any(name.startswith(prefix) for name in files):
            services.add(service)
    return sorted(services)


def kotlin_test_classes(files: list[str], service: str) -> list[str]:
    """Test classes covering the changed Kotlin files of one API service.

    Changed test files contribute their own class; changed main files
    contribute every test class whose source references the changed
    class name. Empty when nothing Kotlin changed under the service.
    """
    try:
        catalog = json.loads((ROOT / "apps.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return []
    jar = (
        catalog.get("apiJars", {}).get(service)
        if isinstance(catalog.get("apiJars"), dict)
        else None
    )
    if not isinstance(jar, str):
        return []
    prefix = jar.split("/build/", 1)[0] + "/"
    classes: set[str] = set()
    stems: set[str] = set()
    for name in files:
        if not name.startswith(prefix) or not name.endswith(".kt"):
            continue
        marker = "/src/test/kotlin/"
        main_marker = "/src/main/kotlin/"
        if marker in f"/{name}" and name.split(marker, 1)[1]:
            rel = name.split(marker, 1)[1]
            classes.add(rel.removesuffix(".kt").replace("/", "."))
        elif main_marker in f"/{name}":
            stems.add(pathlib.Path(name).stem)
    if stems:
        test_root = ROOT / prefix / "src/test"
        for test_file in test_root.rglob("*.kt"):
            try:
                text = test_file.read_text(encoding="utf-8", errors="replace")
            except OSError:
                continue
            if any(re.search(rf"\b{re.escape(stem)}\b", text) for stem in stems):
                rel = test_file.relative_to(ROOT / prefix / "src/test/kotlin")
                classes.add(rel.with_suffix("").as_posix().replace("/", "."))
    return sorted(classes)


def gradlew() -> list[str]:
    """Cross-platform invocation of the committed Gradle wrapper."""
    if os.name == "nt":
        return ["cmd", "/c", str(ROOT / "gradlew.bat")]
    return [str(ROOT / "gradlew")]


def execute_steps(steps: list[Step], parallel_from: int) -> int:
    """Run gated steps in order: sequential prefix, then the parallel tail."""
    for label, argv, cwd, env in steps[:parallel_from]:
        print(f"pre-push: {label}")
        if run(argv, cwd, env) != 0:
            print(f"pre-push: FAILED: {label}")
            print("pre-push: fix it, or bypass once with `git push --no-verify`")
            return 1
    failed = run_steps_parallel(steps[parallel_from:])
    if failed is not None:
        print(f"pre-push: FAILED: {failed}")
        print("pre-push: fix it, or bypass once with `git push --no-verify`")
        return 1
    print("pre-push: all gates passed")
    return 0


def main() -> int:
    ranges = push_ranges()
    files = changed_files(ranges)
    workspaces = affected_workspaces(files)
    apis = api_services_for_files(files)
    build_inputs = build_inputs_changed(files)
    ws_label = ", ".join(sorted(workspaces)) or "none"
    print(f"pre-push: {len(files)} changed files, workspaces: {ws_label}")
    if build_inputs:
        print("pre-push: build inputs changed")
    if apis:
        print(f"pre-push: changed APIs: {', '.join(apis)}")

    steps: list[tuple[str, list[str], pathlib.Path, dict[str, str] | None]] = []
    if ranges:
        for base, tip in ranges:
            steps.append(
                (
                    f"git diff --check {base[:7]}..{tip[:7]}",
                    ["git", "diff", "--check", f"{base}..{tip}", "--"],
                    ROOT,
                    None,
                )
            )
    else:
        steps.append(("git diff --check", ["git", "diff", "--check", "--"], ROOT, None))

    # The pushed-range file list rides in a temp file, not the environment:
    # a few hundred paths JSON-encoded overflow the Windows env block when
    # spawning the steps below, which failed the whole gate on large pushes.
    changed_path: pathlib.Path | None = None
    if files:
        with tempfile.NamedTemporaryFile(
            mode="w", suffix=".json", delete=False, encoding="utf-8"
        ) as handle:
            json.dump(files, handle)
            changed_path = pathlib.Path(handle.name)
    file_env = (
        {"VERIFY_CHANGED_FILES_FILE": str(changed_path)} if changed_path else None
    )
    scoped_env = file_env if ranges else None
    steps.append(
        (
            "tools/verify.py --changed",
            [sys.executable, "tools/verify.py", "--changed"],
            ROOT,
            scoped_env,
        )
    )

    steps.append(
        (
            "npm run test:scripts:changed",
            ["npm", "run", "test:scripts:changed"],
            ROOT,
            file_env,
        )
    )
    if build_inputs:
        steps.append(("./gradlew checkAll", [*gradlew(), "checkAll"], ROOT, None))

    e2e_changed = any("/e2e/" in f"/{name}" for name in files)
    ws_scripts = ("typecheck", "build", "test") + (("test:e2e",) if e2e_changed else ())
    parallel_from = len(steps)
    for ws_name in ordered_workspaces(set(workspaces)):
        for script in ws_scripts:
            steps.append(
                (
                    f"npm run {script} -w {ws_name} (if present)",
                    ["npm", "run", script, "--workspace", ws_name, "--if-present"],
                    ROOT,
                    None,
                )
            )
    for service in apis:
        # Scoped: detekt always (fast, file-level findings), tests only for
        # classes covering changed files. Full :check (all tests + coverage
        # verification) stays with CI; a changed main file with no
        # referencing test falls back to the service's full test suite.
        steps.append(
            (
                f"./gradlew :{service}:detekt",
                [*gradlew(), f":{service}:detekt"],
                ROOT,
                None,
            )
        )
        classes = kotlin_test_classes(files, service)
        test_argv = [*gradlew(), f":{service}:test"]
        if classes:
            for cls in classes:
                test_argv.extend(["--tests", cls])
            label = f"./gradlew :{service}:test ({len(classes)} changed-file classes)"
        else:
            label = (
                f"./gradlew :{service}:test (full, changed files have no scoped tests)"
            )
        steps.append((label, test_argv, ROOT, None))

    try:
        return execute_steps(steps, parallel_from)
    finally:
        if changed_path is not None:
            changed_path.unlink(missing_ok=True)


if __name__ == "__main__":
    sys.exit(main())
