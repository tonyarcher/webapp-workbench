"""Gradle/CI version bump helpers for update_versions."""

from __future__ import annotations

import re
import urllib.error
import urllib.request
from collections.abc import Callable
from pathlib import Path
from typing import Any


def _uv() -> Any:  # noqa: ANN401
    from tools import update_versions as mod

    return mod


def gradle_build_files(root: Path, projects: set[str] | None) -> list[Path]:
    """build.gradle.kts files for selected projects (or all API modules)."""
    if projects is None:
        return sorted(
            p
            for p in root.glob("apps/**/build.gradle.kts")
            if "node_modules" not in p.parts
        )
    wanted: list[Path] = []
    seen: set[Path] = set()
    for app in _uv().load_apps(root):
        app_id = str(app.get("id", ""))
        if app_id not in projects:
            continue
        for hint in _uv()._app_dir_hints(app_id):
            for p in sorted((root / hint).glob("**/build.gradle.kts")):
                if "node_modules" not in p.parts and p not in seen:
                    seen.add(p)
                    wanted.append(p)
        # also direct api path from apps.json apiJars
    # fallback: scan all and match by dir
    if not wanted:
        for p in sorted(root.glob("apps/**/build.gradle.kts")):
            if "node_modules" in p.parts:
                continue
            rel = p.relative_to(root).as_posix()
            if (
                any(
                    rel.startswith(f"apps/{pid}") or f"/{pid}/" in f"/{rel}"
                    for pid in projects
                )
                and p not in seen
            ):
                seen.add(p)
                wanted.append(p)
    return wanted


def _latest_maven(group: str, artifact: str) -> str:
    """Latest version from Maven Central metadata."""
    path = group.replace(".", "/") + "/" + artifact
    url = f"https://repo.maven.apache.org/maven2/{path}/maven-metadata.xml"
    xml = _uv().fetch_text(url)
    m = re.search(r"<release>([^<]+)</release>", xml)
    if not m:
        m = re.search(r"<latest>([^<]+)</latest>", xml)
    if not m:
        # fallback: last version tag
        versions = re.findall(r"<version>([^<]+)</version>", xml)
        if not versions:
            raise ValueError(f"no versions for {group}:{artifact}")
        return versions[-1]
    return m.group(1)


def _latest_gradle_plugin(plugin_id: str) -> str:
    """Latest version for a Gradle plugin from the Plugin Portal."""
    path = plugin_id.replace(".", "/") + "/" + plugin_id + ".gradle.plugin"
    url = f"https://plugins.gradle.org/m2/{path}/maven-metadata.xml"
    xml = _uv().fetch_text(url)
    m = re.search(r"<version>([^<]+)</version>", xml)
    # take the last <version> (latest) rather than <release> which can be missing
    versions = re.findall(r"<version>([^<]+)</version>", xml)
    if versions:
        return versions[-1]
    if m:
        return m.group(1)
    raise ValueError(f"no versions for plugin {plugin_id}")


def _is_stable(version: str) -> bool:
    v = version.lower()
    return not any(
        x in v
        for x in ("alpha", "beta", "rc", "m1", "m2", "m3", "snapshot", "-milestone")
    )


def _pick_latest(current: str, latest: str) -> str:
    """Prefer stable latest unless current is already pre-release."""
    if _is_stable(latest) or not _is_stable(current):
        return latest
    return current


def _gradle_latest(
    cache: dict[str, str], key: str, cur: str, fetch: Callable[[], str]
) -> str | None:
    if key not in cache:
        try:
            cache[key] = _pick_latest(cur, fetch())
        except (urllib.error.URLError, OSError, ValueError, TimeoutError):
            return None
    return cache[key]


def _bump_gradle_text(
    text: str, rel: str, cache: dict[str, str], apply: bool
) -> tuple[str, list[str]]:
    updated = text
    lines: list[str] = []
    version_bumps: dict[str, str] = {}

    for m in re.finditer(r'kotlin\("([^"]+)"\)\s+version\s+"([^"]+)"', text):
        name, cur = m.group(1), m.group(2)
        lat = _gradle_latest(
            cache,
            f"kotlin:{name}",
            cur,
            lambda n=name: _latest_gradle_plugin(f"org.jetbrains.kotlin.{n}"),
        )
        if lat is None:
            lines.append(f"gradle {rel}: kotlin({name}) {cur} -> (error)")
            continue
        lines.append(f"gradle {rel}: kotlin({name}) {cur} -> {lat}")
        if apply and lat != cur:
            updated = updated.replace(
                f'kotlin("{name}") version "{cur}"',
                f'kotlin("{name}") version "{lat}"',
                1,
            )

    for m in re.finditer(r'id\("([^"]+)"\)\s+version\s+"([^"]+)"', text):
        pid, cur = m.group(1), m.group(2)
        lat = _gradle_latest(
            cache, f"plugin:{pid}", cur, lambda p=pid: _latest_gradle_plugin(p)
        )
        if lat is None:
            lines.append(f"gradle {rel}: plugin {pid} {cur} -> (error)")
            continue
        lines.append(f"gradle {rel}: plugin {pid} {cur} -> {lat}")
        if apply and lat != cur:
            updated = updated.replace(
                f'id("{pid}") version "{cur}"', f'id("{pid}") version "{lat}"', 1
            )

    for m in re.finditer(
        r'"([A-Za-z0-9_.-]+):([A-Za-z0-9_.-]+):([0-9][A-Za-z0-9_.-]*)"', text
    ):
        group, artifact, cur = m.group(1), m.group(2), m.group(3)
        lat = _gradle_latest(
            cache,
            f"dep:{group}:{artifact}",
            cur,
            lambda g=group, a=artifact: _latest_maven(g, a),
        )
        if lat is None:
            lines.append(f"gradle {rel}: {group}:{artifact} {cur} -> (error)")
            continue
        lines.append(f"gradle {rel}: {group}:{artifact} {cur} -> {lat}")
        if lat != cur:
            version_bumps[cur] = lat
        if apply and lat != cur:
            updated = updated.replace(
                f'"{group}:{artifact}:{cur}"', f'"{group}:{artifact}:{lat}"'
            )

    for old_ver, new_ver in version_bumps.items():
        if apply and old_ver != new_ver:
            updated = updated.replace(
                f'useVersion("{old_ver}")', f'useVersion("{new_ver}")'
            )
    return updated, lines


def bump_gradle_deps(
    root: Path, apply: bool, projects: set[str] | None = None
) -> list[str]:
    """Report (and optionally write) latest Gradle plugin/dependency versions."""
    files = gradle_build_files(root, projects)
    if not files:
        return ["gradle: no matching build.gradle.kts files"]
    cache: dict[str, str] = {}
    lines: list[str] = []
    for path in files:
        text = path.read_text(encoding="utf-8")
        updated, file_lines = _bump_gradle_text(
            text, path.relative_to(root).as_posix(), cache, apply
        )
        lines.extend(file_lines)
        if apply and updated != text:
            path.write_text(updated, encoding="utf-8", newline="\n")
    if not lines:
        lines.append("gradle: no versioned plugins/dependencies found")
    return lines


def _service_names_for_projects(root: Path, projects: set[str]) -> set[str]:
    names: set[str] = set()
    for app in _uv().load_apps(root):
        if str(app.get("id", "")) not in projects:
            continue
        services = app.get("services")
        if isinstance(services, list):
            for svc in services:
                if isinstance(svc, str):
                    names.add(svc)
    return names


def _compose_service_images(text: str) -> dict[str, tuple[str, str]]:
    """Map compose service name -> (image, tag) for services with image:."""
    out: dict[str, tuple[str, str]] = {}
    current: str | None = None
    for line in text.splitlines():
        m = re.match(r"^  ([A-Za-z0-9_.-]+):\s*$", line)
        if m:
            current = m.group(1)
            continue
        if current and line.startswith("    image:"):
            m2 = re.match(r"^\s*image:\s*(\S+)\s*$", line)
            if m2:
                ref = m2.group(1).strip('"').strip("'")
                if ":" in ref and "$" not in ref and "{" not in ref:
                    image, tag = ref.rsplit(":", 1)
                    out[current] = (image, tag)
    return out


def _bump_docker_compose_filtered(
    root: Path, apply: bool, service_names: set[str]
) -> list[str]:
    """Bump compose image lines only for selected service names."""
    compose = root / "deploy/docker-compose.yml"
    if not compose.is_file() or not service_names:
        return []
    text = compose.read_text(encoding="utf-8")
    lines_out: list[str] = []
    updated = text
    svc_images = _compose_service_images(text)
    for svc in sorted(service_names):
        if svc not in svc_images:
            continue
        image, tag = svc_images[svc]
        latest = _uv().latest_docker_tag(image, tag)
        rel = compose.relative_to(root).as_posix()
        lines_out.append(f"docker {rel}: {image}:{tag} -> {image}:{latest}")
        if apply and latest != tag:
            old_line = f"    image: {image}:{tag}"
            new_line = f"    image: {image}:{latest}"
            if old_line in updated:
                updated = updated.replace(old_line, new_line, 1)
            else:
                updated = _uv().replace_image_tag(updated, image, tag, latest)
    if apply and updated != text:
        compose.write_text(updated, encoding="utf-8", newline="\n")
    return lines_out


def _apply_docker(root: Path, projects: set[str] | None, apply: bool) -> list[str]:
    files = _uv().project_dockerfiles(root, projects)
    include_compose = _wants_project(root, projects)
    if projects is not None and "root" not in projects:
        docker_lines = _uv().bump_docker(
            root, apply, files=files, include_compose=False
        )
        compose = _uv().project_compose(root, projects)
        if compose and compose.is_file():
            svc_names = _service_names_for_projects(root, projects)
            docker_lines.extend(_bump_docker_compose_filtered(root, apply, svc_names))
        return docker_lines
    return _uv().bump_docker(root, apply, files=files, include_compose=include_compose)


def _wants_project(root: Path, projects: set[str] | None) -> bool:
    return projects is None or "root" in projects
