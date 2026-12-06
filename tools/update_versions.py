"""Update project version pins to latest, on demand.

Run: python tools/update_versions.py [--apply] [--apply-typescript] [--apply-actions]

Dry-run by default: prints current and latest versions across the project
(CI Python linters, Gradle wrapper, TypeScript pins, GitHub Actions) and
changes nothing. '--apply' writes the Python linter pins in
'.github/workflows/ci.yml' and the Gradle wrapper version. TypeScript and
Actions majors are report-only unless '--apply-typescript' /
'--apply-actions' is also passed, because both need a build/test pass
before they are safe to land.

Network: PyPI, the npm registry, services.gradle.org, and (for Actions)
the GitHub API. 'GITHUB_TOKEN' is used when set, for API rate limits,
and is only sent to api.github.com. Verify afterwards:
'python tools/verify.py --changed', plus the affected workspace tests
for TypeScript or Actions changes.

Only stdlib is used (argparse, json, os, re, urllib).
"""

from __future__ import annotations

import argparse
import json
import os
import re
import urllib.request
from collections.abc import Mapping
from pathlib import Path
from typing import cast

ROOT = Path(__file__).resolve().parent.parent
CI_WORKFLOW = ".github/workflows/ci.yml"
GRADLE_PROPERTIES = "gradle/wrapper/gradle-wrapper.properties"
PYTHON_PACKAGES = ("ruff", "ty", "yamllint", "sqlfluff")
USER_AGENT = "webapp-workbench-update-versions"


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


def latest_pypi(package: str) -> str:
    """Latest release version of a package on PyPI."""
    info = fetch_json(f"https://pypi.org/pypi/{package}/json").get("info")
    if not isinstance(info, dict):
        raise TypeError(f"missing or non-object field 'info' for {package}")
    return string_field(cast("dict[str, object]", info), "version")


def latest_gradle() -> str:
    """Latest stable Gradle version."""
    return string_field(
        fetch_json("https://services.gradle.org/versions/current"), "version"
    )


def latest_typescript() -> str:
    """Latest typescript version on the npm registry."""
    data = fetch_json("https://registry.npmjs.org/typescript/latest")
    return string_field(data, "version")


def latest_action_major(repo: str) -> int:
    """Latest major version of a GitHub Action, from its newest release tag.

    Nested refs (gradle/actions/setup-gradle) release from the repo named by
    the first two path segments; the rest is the action directory inside it.
    """
    api_repo = "/".join(repo.split("/")[:2])
    url = f"https://api.github.com/repos/{api_repo}/releases/latest"
    tag = string_field(fetch_json(url), "tag_name")
    match = re.match(r"v(\d+)", tag)
    if match is None:
        raise ValueError(f"unparsable release tag for {repo}: {tag!r}")
    return int(match.group(1))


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


def action_refs(text: str) -> list[tuple[str, int]]:
    """Unique (repo, major) pairs from uses: lines, first-seen order."""
    seen: dict[str, int] = {}
    pattern = r"uses:\s*([A-Za-z0-9_.-]+(?:/[A-Za-z0-9_.-]+)+)@v(\d+)"
    for match in re.finditer(pattern, text):
        seen.setdefault(match.group(1), int(match.group(2)))
    return list(seen.items())


def replace_action_refs(text: str, majors: Mapping[str, int]) -> str:
    """Rewrite uses: refs to the given majors."""
    for repo, major in majors.items():
        pattern = rf"(uses:\s*{re.escape(repo)})@v\d+"
        text = re.sub(pattern, rf"\g<1>@v{major}", text)
    return text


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


def bump_gradle(root: Path, apply: bool) -> list[str]:
    """Report (and optionally write) the latest Gradle wrapper version."""
    path = root / GRADLE_PROPERTIES
    text = path.read_text(encoding="utf-8")
    current = gradle_version(text)
    latest = latest_gradle()
    lines = [f"gradle (wrapper): {current} -> {latest}"]
    if apply and latest != current:
        updated = replace_gradle_version(text, latest)
        if "distributionSha256sum=" in updated:
            updated = replace_gradle_sha(updated, gradle_sha256(latest))
        path.write_text(updated, encoding="utf-8", newline="\n")
    return lines


def bump_typescript(root: Path, apply: bool) -> list[str]:
    """Report (and optionally write) latest TypeScript pins per package.json."""
    latest = latest_typescript()
    lines: list[str] = []
    for path in typescript_package_files(root):
        text = path.read_text(encoding="utf-8")
        updated, count = rewrite_typescript(text, latest)
        if not count:
            continue
        rel = path.relative_to(root).as_posix()
        lines.append(f"typescript {rel}: {typescript_spec(text)} -> {latest}")
        if apply:
            path.write_text(updated, encoding="utf-8", newline="\n")
    return lines or [f"typescript: not pinned (latest {latest})"]


def bump_actions(root: Path, apply: bool) -> list[str]:
    """Report (and optionally write) latest GitHub Actions majors in ci.yml."""
    path = root / CI_WORKFLOW
    text = path.read_text(encoding="utf-8")
    refs = action_refs(text)
    majors = {repo: latest_action_major(repo) for repo, _ in refs}
    lines = [f"actions {repo}: v{major} -> v{majors[repo]}" for repo, major in refs]
    if apply:
        path.write_text(
            replace_action_refs(text, majors), encoding="utf-8", newline="\n"
        )
    return lines


def main(argv: list[str] | None = None) -> int:
    """Print current -> latest per section; write only with --apply flags."""
    parser = argparse.ArgumentParser(
        description="Update project version pins to latest."
    )
    parser.add_argument(
        "--apply", action="store_true", help="write Python pins and Gradle wrapper"
    )
    parser.add_argument(
        "--apply-typescript", action="store_true", help="also write TypeScript pins"
    )
    parser.add_argument(
        "--apply-actions", action="store_true", help="also write Actions majors"
    )
    args = parser.parse_args(argv)
    lines = [
        *bump_python_pins(ROOT, args.apply),
        *bump_gradle(ROOT, args.apply),
        *bump_typescript(ROOT, args.apply_typescript),
        *bump_actions(ROOT, args.apply_actions),
    ]
    print("\n".join(lines))
    if args.apply or args.apply_typescript or args.apply_actions:
        print("\nApplied. Verify with: python tools/verify.py --changed")
    else:
        print("\nDry run. Re-run with --apply to write Python/Gradle pins.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
