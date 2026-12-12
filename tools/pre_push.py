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
import subprocess
import sys
import tempfile
from collections.abc import Mapping
from typing import Any

ROOT = pathlib.Path(__file__).resolve().parent.parent

# Step execution lives in step_runner.py; re-exported here so existing
# callers and tests keep importing both names from tools.pre_push.
sys.path.insert(0, str(ROOT))
from tools.step_runner import Step, execute_steps, run_steps_parallel  # noqa: E402, F401

ZERO = "0" * 40


# Past this many scoped classes, --tests args overflow the Windows
# command-line limit; the full suite runs instead (238-class case failed).
MAX_SCOPED_TEST_CLASSES = 100


def cap_scoped_classes(classes: list[str]) -> list[str]:
    """Drop the scoped class list past the command-line cap (full suite runs)."""
    return classes if len(classes) <= MAX_SCOPED_TEST_CLASSES else []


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


def manifest_fields_changed(old: Mapping[str, Any], new: Mapping[str, Any]) -> bool:
    """True when root manifest fields that affect every workspace differ."""
    keys = ("dependencies", "devDependencies", "scripts", "workspaces")
    return any(old.get(key) != new.get(key) for key in keys)


def _manifest_at(ref: str) -> dict[str, Any] | None:
    proc = subprocess.run(
        ["git", "show", f"{ref}:package.json"],
        cwd=ROOT,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        check=False,
    )
    if proc.returncode != 0:
        return None
    try:
        parsed = json.loads(proc.stdout)
    except ValueError:
        return None
    return parsed if isinstance(parsed, dict) else None


def root_manifest_affects_all(ranges: list[tuple[str, str]]) -> bool:
    """Whether the pushed range changes root manifest deps/scripts/workspaces.

    Falls back to seeding everything when a base manifest cannot be read,
    so an unreadable range never silently narrows the gate.
    """
    try:
        current = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return True
    bases = [base for base, _tip in ranges] or ["HEAD"]
    for base in bases:
        shown = _manifest_at(base)
        if shown is None or manifest_fields_changed(shown, current):
            return True
    return False


def affected_workspaces(
    changed_names: list[str], root_manifest_changed: bool = False
) -> dict[str, pathlib.Path]:
    """Changed workspaces plus every workspace that depends on them.

    root_manifest_changed seeds the whole catalog; the caller computes it
    from the actual manifest diff so a description-only or lockfile-only
    touch does not fan out to every workspace.
    """
    catalog = all_workspaces()
    seeds: set[str] = set()
    for name in changed_names:
        found = workspace_of(name)
        if found is not None:
            seeds.add(found[0])
    if root_manifest_changed:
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
    """Gradle build-logic inputs whose change invalidates every module's build.

    apps.json is deliberately absent: settings evaluation validates the
    catalog on any Gradle invocation, and main() adds a cheap projects
    step for it instead of the full checkAll this gate triggers.
    """
    roots = {
        "build.gradle.kts",
        "settings.gradle.kts",
        "gradlew",
        "gradlew.bat",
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


def build_api_chain(service: str, files: list[str]) -> list[Step]:
    """Detekt plus scoped tests for one API; full suite when unscoped or capped."""
    chain: list[Step] = [
        (
            f"./gradlew :{service}:detekt",
            [*gradlew(), f":{service}:detekt"],
            ROOT,
            None,
        )
    ]
    raw_classes = kotlin_test_classes(files, service)
    classes = cap_scoped_classes(raw_classes)
    test_argv = [*gradlew(), f":{service}:test"]
    if classes:
        for cls in classes:
            test_argv.extend(["--tests", cls])
        label = f"./gradlew :{service}:test ({len(classes)} changed-file classes)"
    else:
        reason = (
            f"{len(raw_classes)} scoped classes over cap {MAX_SCOPED_TEST_CLASSES}"
            if raw_classes
            else "changed files have no scoped tests"
        )
        label = f"./gradlew :{service}:test (full, {reason})"
    chain.append((label, test_argv, ROOT, None))
    return chain


def main() -> int:
    ranges = push_ranges()
    files = changed_files(ranges)
    workspaces = affected_workspaces(files, root_manifest_affects_all(ranges))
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
    if "apps.json" in files:
        # Catalog validation runs at project configuration on any Gradle
        # invocation; projects is the cheapest one that still evaluates it.
        steps.append(("./gradlew projects", [*gradlew(), "projects"], ROOT, None))

    e2e_changed = any("/e2e/" in f"/{name}" for name in files)
    ws_scripts = ("typecheck", "build", "test") + (("test:e2e",) if e2e_changed else ())
    chains: list[list[Step]] = []
    for ws_name in ordered_workspaces(set(workspaces)):
        chain: list[Step] = []
        for script in ws_scripts:
            chain.append(
                (
                    f"npm run {script} -w {ws_name} (if present)",
                    ["npm", "run", script, "--workspace", ws_name, "--if-present"],
                    ROOT,
                    None,
                )
            )
        chains.append(chain)
    for service in apis:
        # Scoped per service: detekt always, tests scoped to changed files
        # (full suite when unscoped or past the command-line cap).
        chains.append(build_api_chain(service, files))

    try:
        return execute_steps(steps, chains)
    finally:
        if changed_path is not None:
            changed_path.unlink(missing_ok=True)


if __name__ == "__main__":
    sys.exit(main())
