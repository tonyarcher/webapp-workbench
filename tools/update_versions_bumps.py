"""Docker/npm/CI/project helpers for update_versions."""

from __future__ import annotations

import json
import os
import re
import types
import urllib.error
import urllib.request
from collections.abc import Mapping, Sequence
from pathlib import Path
from typing import cast


def _uv() -> types.ModuleType:
    from tools import update_versions as mod

    return mod


def _fetch_json_list(url: str) -> list[object]:
    uv = _uv()
    headers = {"User-Agent": uv.USER_AGENT}
    token = os.environ.get("GITHUB_TOKEN", "")
    if token and url.startswith("https://api.github.com/"):
        headers["Authorization"] = f"Bearer {token}"
    request = urllib.request.Request(url, headers=headers)
    with urllib.request.urlopen(request) as response:
        data = json.load(response)
    if not isinstance(data, list):
        raise TypeError("expected JSON list")
    return data


def load_apps(root: Path) -> list[dict[str, object]]:
    """Load app entries from apps.json."""
    data = json.loads((root / "apps.json").read_text(encoding="utf-8"))
    apps = data.get("apps")
    if not isinstance(apps, list):
        raise TypeError("apps.json.apps: expected a list")
    return [cast("dict[str, object]", a) for a in apps if isinstance(a, dict)]


def app_ids(root: Path) -> list[str]:
    """Known project ids from apps.json, plus 'root'."""
    return [str(a["id"]) for a in load_apps(root) if "id" in a] + ["root"]


def workspace_package_jsons(root: Path) -> dict[str, Path]:
    """Map npm workspace package name to its package.json path."""
    result: dict[str, Path] = {}
    for path in _uv().typescript_package_files(root):
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            continue
        name = data.get("name")
        if isinstance(name, str) and name:
            result[name] = path
    return result


def project_package_files(root: Path, projects: set[str] | None) -> list[Path]:
    """Package.json files owned by the selected projects (or all)."""
    if projects is None:
        return _uv().typescript_package_files(root)
    by_name = workspace_package_jsons(root)
    wanted: list[Path] = []
    seen: set[Path] = set()

    def add(path: Path) -> None:
        if path.is_file() and path not in seen:
            seen.add(path)
            wanted.append(path)

    if "root" in projects:
        add(root / "package.json")

    for app in load_apps(root):
        app_id = str(app.get("id", ""))
        if app_id not in projects:
            continue
        workspaces = app.get("workspaces")
        if isinstance(workspaces, list):
            for ws in workspaces:
                if isinstance(ws, str) and ws in by_name:
                    add(by_name[ws])
        # Fallback: also include package.json files under the app's conventional dirs.
        for hint in _app_dir_hints(app_id):
            for path in sorted((root / hint).glob("**/package.json")):
                if "node_modules" not in path.parts:
                    add(path)
    return wanted


def _app_dir_hints(app_id: str) -> list[str]:
    """Likely directory prefixes for an app id."""
    # direct: apps/<id>/..., also handle ids like times-up-api -> apps/times-up/api
    hints = [f"apps/{app_id}"]
    if app_id.endswith("-api"):
        base = app_id[: -len("-api")]
        hints.append(f"apps/{base}/api")
    # common: user-web -> apps/user/app
    if app_id == "user-web":
        hints.append("apps/user/app")
    return hints


def project_dockerfiles(root: Path, projects: set[str] | None) -> list[Path]:
    """Dockerfiles owned by selected projects (or all)."""
    all_files = sorted(
        p for p in (root / "deploy").glob("*/Dockerfile*") if p.is_file()
    )
    if projects is None:
        return all_files
    service_owner: dict[str, str] = {}
    for app in load_apps(root):
        app_id = str(app.get("id", ""))
        services = app.get("services")
        if isinstance(services, list):
            for svc in services:
                if isinstance(svc, str):
                    service_owner[svc] = app_id
    wanted: list[Path] = []
    for path in all_files:
        # deploy/<service>/Dockerfile -> service
        service = path.parent.name
        owner = service_owner.get(service, "root")
        if owner in projects:
            wanted.append(path)
    return wanted


def project_compose(root: Path, projects: set[str] | None) -> Path | None:
    """Return compose file path if it should be scanned."""
    if projects is None or "root" in projects:
        return root / "deploy/docker-compose.yml"
    # Include compose when any selected project has a service image in it.
    return root / "deploy/docker-compose.yml" if projects else None


def selected_types(requested: Sequence[str] | None) -> list[str]:
    """Validate and normalize --type selections."""
    if not requested:
        return list(_uv().ALL_TYPES)
    # support comma-separated
    raw: list[str] = []
    for item in requested:
        raw.extend(part.strip() for part in item.split(",") if part.strip())
    unknown = [t for t in raw if t not in _uv().ALL_TYPES]
    if unknown:
        raise SystemExit(
            f"unknown type(s): {', '.join(unknown)} "
            f"(known: {', '.join(_uv().ALL_TYPES)})"
        )
    # preserve order, dedupe
    out: list[str] = []
    for t in raw:
        if t not in out:
            out.append(t)
    return out


def selected_projects(root: Path, requested: Sequence[str] | None) -> set[str] | None:
    """Validate --project selections. None means all."""
    if not requested:
        return None
    raw: list[str] = []
    for item in requested:
        raw.extend(part.strip() for part in item.split(",") if part.strip())
    known = set(app_ids(root))
    unknown = [p for p in raw if p not in known]
    if unknown:
        raise SystemExit(
            f"unknown project(s): {', '.join(unknown)} "
            f"(known: {', '.join(sorted(known))})"
        )
    return set(raw)


def _docker_hub_repo(image: str) -> str:
    """Normalize an image name to a Docker Hub repo path (namespace/name)."""
    # strip registry prefix if docker hub
    name = image.split("@", 1)[0]
    if "/" not in name:
        return f"library/{name}"
    return name


def _parse_tag(tag: str) -> tuple[str, tuple[int, ...], str]:
    """Split tag into (v-prefix, numeric parts, suffix)."""
    m = re.match(r"^(v?)(\d+(?:\.\d+)*)(.*)$", tag)
    if not m:
        return ("", (), tag)
    nums = tuple(int(x) for x in m.group(2).split("."))
    return (m.group(1), nums, m.group(3))


def _version_key(nums: tuple[int, ...]) -> tuple[int, ...]:
    # pad for comparison
    return nums + (0,) * (4 - len(nums))


def latest_docker_tag(image: str, tag: str) -> str:
    """Latest Docker Hub tag with same shape/suffix, same major, same nginx lane."""
    prefix, nums, suffix = _parse_tag(tag)
    if not nums:
        return tag
    repo = _docker_hub_repo(image)
    best = tag
    best_nums = nums
    url: str | None = (
        f"https://hub.docker.com/v2/repositories/{repo}/tags?page_size=100&ordering=last_updated"
    )
    pages = 0
    while url and pages < 5:
        pages += 1
        try:
            data = _uv().fetch_json(url)
        except (urllib.error.URLError, OSError, ValueError, TimeoutError):
            break
        results = data.get("results")
        if not isinstance(results, list):
            break
        for item in results:
            if not isinstance(item, dict):
                continue
            name = item.get("name")
            if not isinstance(name, str):
                continue
            p, n, s = _parse_tag(name)
            if p != prefix or s != suffix or len(n) != len(nums):
                continue
            # stay within same major.
            if n[0] != nums[0]:
                continue
            # nginx 1.x: keep even/odd minor lane (stable vs mainline).
            is_nginx_lane = len(nums) >= 2 and nums[0] == 1
            if is_nginx_lane and (n[1] % 2) != (nums[1] % 2):
                continue
            # avoid pre-release-ish suffix remnants
            if any(
                c.isalpha()
                for c in s.replace("alpine", "")
                .replace("jre", "")
                .replace("jdk", "")
                .replace("slim", "")
                .replace("windowsservercore", "")
                .replace("ltsc2022", "")
                .replace("-", "")
                .replace(".", "")
            ):
                continue
            if _version_key(n) > _version_key(best_nums):
                best_nums = n
                best = name
        next_url = data.get("next")
        url = next_url if isinstance(next_url, str) and next_url else None
    return best


def _image_refs_in_text(text: str) -> list[tuple[str, str, str]]:
    """Return (full_match, image, tag) for image refs in Dockerfile/compose."""
    refs: list[tuple[str, str, str]] = []
    for m in re.finditer(r"(?m)^(FROM\s+)(\S+)", text):
        image_ref = m.group(2)
        if ":" not in image_ref or image_ref.startswith("$"):
            continue
        image, tag = image_ref.rsplit(":", 1)
        if tag in {"latest"} or "$" in tag or "{" in tag:
            continue
        refs.append((image_ref, image, tag))
    for m in re.finditer(r"(?m)^(\s*image:\s*)(\S+)", text):
        image_ref = m.group(2).strip().strip('"').strip("'")
        if ":" not in image_ref or "$" in image_ref or "{" in image_ref:
            continue
        image, tag = image_ref.rsplit(":", 1)
        refs.append((image_ref, image, tag))
    return refs


def replace_image_tag(text: str, image: str, old: str, new: str) -> str:
    """Replace an exact image:tag reference."""
    if old == new:
        return text
    pat = rf"(?<![A-Za-z0-9_.-]){re.escape(image)}:{re.escape(old)}(?![A-Za-z0-9_.-])"
    return re.compile(pat).sub(f"{image}:{new}", text)


def bump_docker(
    root: Path,
    apply: bool,
    files: Sequence[Path] | None = None,
    include_compose: bool = True,
) -> list[str]:
    """Report (and optionally write) latest Docker image tags."""
    targets: list[Path] = (
        list(files) if files is not None else project_dockerfiles(root, None)
    )
    compose = root / "deploy/docker-compose.yml"
    if include_compose and compose.is_file() and compose not in targets:
        targets.append(compose)
    # dedupe
    seen: set[Path] = set()
    uniq: list[Path] = []
    for t in targets:
        if t not in seen:
            seen.add(t)
            uniq.append(t)
    targets = uniq

    cache: dict[tuple[str, str], str] = {}
    lines: list[str] = []
    for path in targets:
        text = path.read_text(encoding="utf-8")
        updated = text
        refs = _image_refs_in_text(text)
        seen_refs: set[tuple[str, str]] = set()
        for _, image, tag in refs:
            key = (image, tag)
            if key in seen_refs:
                continue
            seen_refs.add(key)
            if key not in cache:
                cache[key] = latest_docker_tag(image, tag)
            latest = cache[key]
            rel = path.relative_to(root).as_posix()
            lines.append(f"docker {rel}: {image}:{tag} -> {image}:{latest}")
            if apply and latest != tag:
                updated = replace_image_tag(updated, image, tag, latest)
        if apply and updated != text:
            path.write_text(updated, encoding="utf-8", newline="\n")
    return lines


def latest_npm(package: str) -> str:
    """Latest version of an npm package."""
    # scoped packages like @biomejs/biome need encoded slash
    encoded = package.replace("/", "%2f")
    data = _uv().fetch_json(f"https://registry.npmjs.org/{encoded}/latest")
    return _uv().string_field(data, "version")


def _npm_spec_prefix(spec: str) -> str:
    m = re.match(r"^([~^>=<]*)", spec)
    return m.group(1) if m else ""


def bump_npm(root: Path, apply: bool, files: Sequence[Path] | None = None) -> list[str]:
    """Report (and optionally write) latest npm dep/devDep versions."""
    targets = list(files) if files is not None else _uv().typescript_package_files(root)
    cache: dict[str, str] = {}
    lines: list[str] = []
    for path in targets:
        text = path.read_text(encoding="utf-8")
        try:
            data = json.loads(text)
        except json.JSONDecodeError:
            continue
        updated = text
        rel = path.relative_to(root).as_posix()
        for section in ("dependencies", "devDependencies", "peerDependencies"):
            deps = data.get(section)
            if not isinstance(deps, dict):
                continue
            for name, spec in deps.items():
                if not isinstance(name, str) or not isinstance(spec, str):
                    continue
                if spec.startswith(
                    ("workspace:", "file:", "link:", "git+", "http:", "https:")
                ):
                    continue
                if name not in cache:
                    try:
                        cache[name] = _uv().latest_npm(name)
                    except (
                        urllib.error.URLError,
                        OSError,
                        ValueError,
                        TimeoutError,
                    ) as e:
                        lines.append(f"npm {rel}: {name} {spec} -> (error: {e})")
                        continue
                latest = cache[name]
                prefix = _npm_spec_prefix(spec)
                new_spec = f"{prefix}{latest}"
                if spec != new_spec:
                    lines.append(f"npm {rel}: {name} {spec} -> {new_spec}")
                    if apply:
                        old = f'"{name}": "{spec}"'
                        new = f'"{name}": "{new_spec}"'
                        if old in updated:
                            updated = updated.replace(old, new, 1)
        if apply and updated != text:
            path.write_text(updated, encoding="utf-8", newline="\n")
    if not lines:
        lines.append("npm: all dependencies up to date")
    return lines


def latest_action_major(repo: str) -> int:
    """Latest major version of a GitHub Action, from its newest release tag.

    Nested refs (gradle/actions/setup-gradle) release from the repo named by
    the first two path segments; the rest is the action directory inside it.
    """
    api_repo = "/".join(repo.split("/")[:2])
    url = f"https://api.github.com/repos/{api_repo}/releases/latest"
    tag = _uv().string_field(_uv().fetch_json(url), "tag_name")
    match = re.match(r"v(\d+)", tag)
    if match is None:
        raise ValueError(f"unparsable release tag for {repo}: {tag!r}")
    return int(match.group(1))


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


def bump_actions(root: Path, apply: bool) -> list[str]:
    """Report (and optionally write) latest GitHub Actions majors in ci.yml."""
    path = root / _uv().CI_WORKFLOW
    text = path.read_text(encoding="utf-8")
    refs = action_refs(text)
    majors = {repo: latest_action_major(repo) for repo, _ in refs}
    lines = [f"actions {repo}: v{major} -> v{majors[repo]}" for repo, major in refs]
    if apply:
        path.write_text(
            replace_action_refs(text, majors), encoding="utf-8", newline="\n"
        )
    return lines
