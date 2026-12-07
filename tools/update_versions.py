"""Update version pins. Dry-run by default.

Run: python tools/update_versions.py [--apply] [--type T...] [--project P...]
Types: python, gradle-wrapper, typescript, actions, docker, npm, ci (default: all).
Projects: apps.json ids plus 'root' (default: all).
Apply: --apply (python+gradle), --apply-typescript/actions/docker/npm/ci/all.
Network: PyPI, npm, Gradle services, Docker Hub, nodejs.org, GitHub API.
Only stdlib is used.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import urllib.error
import urllib.request
from collections.abc import Mapping, Sequence
from pathlib import Path
from typing import cast

ROOT = Path(__file__).resolve().parent.parent
CI_WORKFLOW = ".github/workflows/ci.yml"
GRADLE_PROPERTIES = "gradle/wrapper/gradle-wrapper.properties"
PYTHON_PACKAGES = ("ruff", "ty", "yamllint", "sqlfluff")
USER_AGENT = "webapp-workbench-update-versions"

ALL_TYPES = (
    "python",
    "gradle-wrapper",
    "typescript",
    "actions",
    "docker",
    "npm",
    "ci",
    "gradle",
)


def fetch_text(url: str) -> str:
    """Fetch a URL as text. Never sends credentials."""
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(request) as response:
        return response.read().decode("utf-8")


def fetch_json(url: str) -> dict[str, object]:
    """Fetch a URL as a JSON object. GITHUB_TOKEN goes only to api.github.com."""
    headers = {"User-Agent": USER_AGENT}
    token = os.environ.get("GITHUB_TOKEN", "")
    if token and url.startswith("https://api.github.com/"):
        headers["Authorization"] = f"Bearer {token}"
    request = urllib.request.Request(url, headers=headers)
    with urllib.request.urlopen(request) as response:
        return cast("dict[str, object]", json.load(response))


def string_field(data: Mapping[str, object], key: str) -> str:
    """One required string field from a JSON object."""
    value = data.get(key)
    if not isinstance(value, str):
        raise TypeError(f"missing or non-string field {key!r}")
    return value


# --- python (CI pip pins) -------------------------------------------------


def latest_pypi(package: str) -> str:
    """Latest release version of a package on PyPI."""
    info = fetch_json(f"https://pypi.org/pypi/{package}/json").get("info")
    if not isinstance(info, dict):
        raise TypeError(f"missing or non-object field 'info' for {package}")
    return string_field(cast("dict[str, object]", info), "version")


def ci_python_pins(text: str) -> dict[str, str]:
    """Package to pinned version ("" when bare) from the pip install line."""
    for line in text.splitlines():
        if "pip install" in line:
            found = re.finditer(r"\b(ruff|ty|yamllint|sqlfluff)(?:==([^\s]+))?", line)
            return {match.group(1): match.group(2) or "" for match in found}
    return {}


def replace_ci_pins(text: str, versions: Mapping[str, str]) -> str:
    """Rewrite the pip install line with pinned versions, bare names included."""
    lines = text.splitlines(keepends=True)
    for index, line in enumerate(lines):
        if "pip install" not in line:
            continue
        for package, version in versions.items():
            line = re.sub(
                rf"\b{package}(==[^\s]+)?(?=\s|$)", f"{package}=={version}", line
            )
        lines[index] = line
    return "".join(lines)


def bump_python_pins(root: Path, apply: bool) -> list[str]:
    """Report (and optionally write) latest CI Python linter pins."""
    path = root / CI_WORKFLOW
    text = path.read_text(encoding="utf-8")
    current = ci_python_pins(text)
    latest = {package: latest_pypi(package) for package in PYTHON_PACKAGES}
    lines = [
        f"python {pkg}: {current.get(pkg, '-')} -> {latest[pkg]}"
        for pkg in PYTHON_PACKAGES
    ]
    if apply:
        path.write_text(replace_ci_pins(text, latest), encoding="utf-8", newline="\n")
    return lines


# --- gradle wrapper -------------------------------------------------------


def latest_gradle() -> str:
    """Latest stable Gradle version."""
    return string_field(
        fetch_json("https://services.gradle.org/versions/current"), "version"
    )


def gradle_version(text: str) -> str:
    """Gradle version named by a wrapper distribution URL."""
    match = re.search(r"gradle-([0-9][^/]*)-bin\.zip", text)
    if match is None:
        raise ValueError("no Gradle distribution URL found")
    return match.group(1)


def replace_gradle_version(text: str, version: str) -> str:
    """Point the wrapper distribution URL at a Gradle version."""
    return re.sub(
        r"gradle-[0-9][^/]*-bin\.zip", f"gradle-{version}-bin.zip", text, count=1
    )


def replace_gradle_sha(text: str, sha256: str) -> str:
    """Rewrite distributionSha256sum when the properties file carries one."""
    return re.sub(
        r"(?m)^distributionSha256sum=.*$", f"distributionSha256sum={sha256}", text
    )


def gradle_sha256(version: str) -> str:
    """Published SHA-256 for a Gradle binary distribution."""
    url = f"https://services.gradle.org/distributions/gradle-{version}-bin.zip.sha256"
    return fetch_text(url).strip()


def bump_gradle(root: Path, apply: bool) -> list[str]:
    """Report (and optionally write) the latest Gradle wrapper version."""
    path = root / GRADLE_PROPERTIES
    text = path.read_text(encoding="utf-8")
    current = gradle_version(text)
    latest = latest_gradle()
    lines = [f"gradle-wrapper: {current} -> {latest}"]
    if apply and latest != current:
        updated = replace_gradle_version(text, latest)
        if "distributionSha256sum=" in updated:
            updated = replace_gradle_sha(updated, gradle_sha256(latest))
        path.write_text(updated, encoding="utf-8", newline="\n")
    return lines


# --- typescript -----------------------------------------------------------


def latest_typescript() -> str:
    """Latest typescript version on the npm registry."""
    data = fetch_json("https://registry.npmjs.org/typescript/latest")
    return string_field(data, "version")


def typescript_package_files(root: Path) -> list[Path]:
    """Root and app package.json files, generated trees excluded."""
    seen: set[Path] = set()
    files: list[Path] = []
    candidates = [root / "package.json", *sorted(root.glob("apps/**/package.json"))]
    for path in candidates:
        if "node_modules" in path.parts or not path.is_file() or path in seen:
            continue
        seen.add(path)
        files.append(path)
    return files


def typescript_spec(text: str) -> str:
    """The declared typescript specifier, or "" when undeclared."""
    match = re.search(r'"typescript"\s*:\s*"([^"]+)"', text)
    return match.group(1) if match else ""


def rewrite_typescript(text: str, version: str) -> tuple[str, int]:
    """Rewrite every typescript specifier, keeping its ~ ^ >= prefix style."""
    pattern = re.compile(r'("typescript"\s*:\s*")([~^>=<]*)([^"]+)(")')

    def repl(match: re.Match[str]) -> str:
        return f"{match.group(1)}{match.group(2)}{version}{match.group(4)}"

    return pattern.subn(repl, text)


def bump_typescript(
    root: Path, apply: bool, files: Sequence[Path] | None = None
) -> list[str]:
    """Report (and optionally write) latest TypeScript pins per package.json."""
    latest = latest_typescript()
    lines: list[str] = []
    for path in files or typescript_package_files(root):
        text = path.read_text(encoding="utf-8")
        updated, count = rewrite_typescript(text, latest)
        if not count:
            continue
        rel = path.relative_to(root).as_posix()
        lines.append(f"typescript {rel}: {typescript_spec(text)} -> {latest}")
        if apply:
            path.write_text(updated, encoding="utf-8", newline="\n")
    return lines or [f"typescript: not pinned (latest {latest})"]


# --- split-out helpers (docker/npm/ci/project mapping) --------------------
import sys as _sys  # noqa: E402

_sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from tools import update_versions_bumps as _bumps  # noqa: E402
from tools import update_versions_gradle as _gradle  # noqa: E402

_image_refs_in_text = _bumps._image_refs_in_text
_app_dir_hints = _bumps._app_dir_hints
_parse_tag = _bumps._parse_tag
app_ids = _bumps.app_ids
bump_docker = _bumps.bump_docker
_apply_docker = _gradle._apply_docker
bump_npm = _bumps.bump_npm
bump_gradle_deps = _gradle.bump_gradle_deps
gradle_build_files = _gradle.gradle_build_files
action_refs = _bumps.action_refs
bump_actions = _bumps.bump_actions
latest_action_major = _bumps.latest_action_major
replace_action_refs = _bumps.replace_action_refs
latest_docker_tag = _bumps.latest_docker_tag
latest_npm = _bumps.latest_npm
load_apps = _bumps.load_apps
project_compose = _bumps.project_compose
project_dockerfiles = _bumps.project_dockerfiles
project_package_files = _bumps.project_package_files
replace_image_tag = _bumps.replace_image_tag
selected_projects = _bumps.selected_projects
selected_types = _bumps.selected_types
workspace_package_jsons = _bumps.workspace_package_jsons


def _wants(projects: set[str] | None, name: str) -> bool:
    """Whether a named global/root scope is selected."""
    return projects is None or name in projects


def latest_node_lts_major() -> str:
    """Latest Node LTS major version number as a string."""
    raw = fetch_text("https://nodejs.org/dist/index.json")
    items = json.loads(raw)
    if not isinstance(items, list):
        raise TypeError("node index: expected list")
    for item in items:
        if isinstance(item, dict) and item.get("lts"):
            v = item.get("version")
            if isinstance(v, str):
                m = re.match(r"v(\d+)", v)
                if m:
                    return m.group(1)
    raise ValueError("no LTS node version found")


def _fetch_json_list(url: str) -> list[object]:
    headers = {"User-Agent": USER_AGENT}
    token = os.environ.get("GITHUB_TOKEN", "")
    if token and url.startswith("https://api.github.com/"):
        headers["Authorization"] = f"Bearer {token}"
    request = urllib.request.Request(url, headers=headers)
    with urllib.request.urlopen(request) as response:
        data = json.load(response)
    if not isinstance(data, list):
        raise TypeError("expected JSON list")
    return data


def latest_python_version() -> str:
    """Latest stable CPython major.minor."""
    items = _fetch_json_list(
        "https://api.github.com/repos/python/cpython/tags?per_page=50"
    )
    best: tuple[int, int] | None = None
    for item in items:
        if not isinstance(item, dict):
            continue
        name = item.get("name")
        if not isinstance(name, str):
            continue
        m = re.match(r"^v(\d+)\.(\d+)\.(\d+)$", name)
        if not m:
            continue
        major, minor, _patch = int(m.group(1)), int(m.group(2)), int(m.group(3))
        if major < 3:
            continue
        cand = (major, minor)
        if best is None or cand > best:
            best = cand
    if best is None:
        raise ValueError("no stable python tag found")
    return f"{best[0]}.{best[1]}"


def bump_ci_tools(root: Path, apply: bool) -> list[str]:
    """Report (and optionally write) CI tool versions (node/java/python)."""
    path = root / CI_WORKFLOW
    text = path.read_text(encoding="utf-8")
    lines: list[str] = []
    updated = text

    # Node
    try:
        node_latest = latest_node_lts_major()
        for m in re.finditer(r'(node-version:\s*"?)(\d+)("?)', text):
            current = m.group(2)
            lines.append(f"ci node-version: {current} -> {node_latest}")
            if apply and current != node_latest:
                updated = re.sub(
                    r'(node-version:\s*"?)\d+("?)',
                    rf"\g<1>{node_latest}\2",
                    updated,
                )
            break
    except (urllib.error.URLError, OSError, ValueError, TimeoutError) as e:
        for m in re.finditer(r'(node-version:\s*"?)(\d+)("?)', text):
            lines.append(f"ci node-version: {m.group(2)} -> (error: {e})")
            break

    # Python
    try:
        py_latest = latest_python_version()
        for m in re.finditer(r'(python-version:\s*")([^"]+)(")', text):
            current = m.group(2)
            lines.append(f"ci python-version: {current} -> {py_latest}")
            if apply and current != py_latest:
                updated = re.sub(
                    r'(python-version:\s*")[^"]+(")',
                    rf"\g<1>{py_latest}\2",
                    updated,
                )
            break
    except (urllib.error.URLError, OSError, ValueError, TimeoutError) as e:
        for m in re.finditer(r'(python-version:\s*")([^"]+)(")', text):
            lines.append(f"ci python-version: {m.group(2)} -> (error: {e})")
            break

    # Java (Temurin)
    try:
        java_latest = _latest_java_temurin()
        for m in re.finditer(r'(java-version:\s*")([^"]+)(")', text):
            current = m.group(2)
            lines.append(f"ci java-version: {current} -> {java_latest}")
            if apply and current != java_latest:
                updated = re.sub(
                    r'(java-version:\s*")[^"]+(")', rf"\g<1>{java_latest}\2", updated
                )
            break
    except (urllib.error.URLError, OSError, ValueError, TimeoutError) as e:
        for m in re.finditer(r'(java-version:\s*")([^"]+)(")', text):
            lines.append(f"ci java-version: {m.group(2)} -> (error: {e})")
            break

    if apply and updated != text:
        path.write_text(updated, encoding="utf-8", newline="\n")
    return lines


def _latest_java_temurin() -> str:
    """Latest available Temurin JDK feature version (best effort)."""
    data = fetch_json("https://api.adoptium.net/v3/info/available_releases")
    # returns available_releases + most_recent_feature_release
    val = data.get("most_recent_feature_release")
    if isinstance(val, int):
        return str(val)
    if isinstance(val, float):
        return str(int(val))
    available = data.get("available_releases")
    if isinstance(available, list) and available:
        nums = [int(x) for x in available if isinstance(x, (int, float))]
        if nums:
            return str(max(nums))
    raise ValueError("could not determine latest temurin release")


def _run_type(root: Path, projects: set[str] | None, kind: str, do: bool) -> list[str]:
    global_types = {
        "python": lambda: bump_python_pins(root, do),
        "gradle-wrapper": lambda: bump_gradle(root, do),
        "actions": lambda: bump_actions(root, do),
        "ci": lambda: bump_ci_tools(root, do),
    }
    if kind in global_types:
        if _wants(projects, "root"):
            return global_types[kind]()
        return [f"{kind}: skipped (global; select 'root')"]
    if kind == "docker":
        return _apply_docker(root, projects, do)
    if kind == "gradle":
        if projects is not None and projects == {"root"}:
            return ["gradle: select an app project (or omit --project)"]
        return bump_gradle_deps(root, do, projects)
    files = project_package_files(root, projects)
    if not files:
        return [f"{kind}: no matching package.json files"]
    if kind == "typescript":
        return bump_typescript(root, do, files=files)
    return bump_npm(root, do, files=files)


def main(argv: list[str] | None = None) -> int:
    """Print current -> latest per section; write only with --apply flags."""
    parser = argparse.ArgumentParser(description="Update project version pins.")
    parser.add_argument("--apply", action="store_true", help="write python + gradle")
    parser.add_argument("--apply-typescript", action="store_true")
    parser.add_argument("--apply-actions", action="store_true")
    parser.add_argument("--apply-docker", action="store_true")
    parser.add_argument("--apply-npm", action="store_true")
    parser.add_argument("--apply-ci", action="store_true")
    parser.add_argument("--apply-gradle", action="store_true")
    parser.add_argument("--apply-all", action="store_true")
    parser.add_argument("--type", action="append", dest="types", help="types to check")
    parser.add_argument(
        "--project", action="append", dest="projects", help="app ids/root"
    )
    args = parser.parse_args(argv)

    types = selected_types(args.types)
    projects = selected_projects(ROOT, args.projects)
    a = args.apply_all
    flags = {
        "python": args.apply or a,
        "gradle-wrapper": args.apply or a,
        "typescript": args.apply_typescript or a,
        "actions": args.apply_actions or a,
        "docker": args.apply_docker or a,
        "npm": args.apply_npm or a,
        "ci": args.apply_ci or a,
        "gradle": args.apply_gradle or a,
    }
    lines: list[str] = []
    for kind in types:
        lines.extend(_run_type(ROOT, projects, kind, flags[kind]))
    print("\n".join(lines))
    if any(flags[k] for k in types):
        print("\nApplied. Verify with: python tools/verify.py --changed")
    else:
        print("\nDry run. Re-run with --apply / --apply-<type> to write.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
