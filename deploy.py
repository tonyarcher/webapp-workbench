#!/usr/bin/env python3
"""Deploy entry point: kick the root Gradle deploy task.

Run: `python3 deploy.py [options] [app...] [-- <compose args>]`
(usually `python deploy.py` on Windows). Gradle builds the host artifacts,
renders the gateway config, mints TLS certs, and drives `docker compose`; this
file maps arguments and preflights the SSH tunnel before Gradle boots.

Only stdlib is used (socket, shutil, subprocess, os, sys).
"""

from __future__ import annotations

import json
import os
import re
import shutil
import socket
import ssl
import subprocess
import sys
import time
import urllib.error
import urllib.request
from collections.abc import Callable

FLAGS = (
    "--local",
    "--remote",
    "--no-build",
    "--build-only",
    "--down",
    "--status",
    "--help",
)

# The same flags after mapping to bare tokens (used to tell flags from app names).
BARE_FLAGS = tuple(flag[2:] for flag in FLAGS)

HELP = """Deploy the compose stack with docker compose.

Usage:
  python deploy.py [options] [app...] [-- <compose args>]

Options:
  --local        Force the local Docker engine
  --remote       Force the tunneled remote engine
  --no-build     Start the stack without rebuilding images
  --build-only   Build images only (do not start containers)
  --down         Stop and remove the whole stack
  --status       Show compose service status
  --help         Show this help
  --dry-run      Print the Gradle command instead of running it

Apps:
  Deploy ids or aliases (times-up, stock, lemmy, ...), or folders (apps/times-up).
  No app names rebuilds every service.

Environment: DOCKER_HOST, DOCKER_TUNNEL (default tcp://127.0.0.1:2375),
DEPLOY_TARGET (auto|local|remote). TLS_HOSTS drives the gateway certs.

Tunnel: a bare deploy targets the remote engine. Before Gradle boots,
deploy.py probes the Docker tunnel (and the object-store forward when a
publish will run) and runs tunnel.sh up itself when either is down. When the
tunnel cannot come up it stops before building -- it never falls through to
a surprise local deploy. Pass --local to deploy locally without a tunnel.
""".strip()


def gradle_argv(argv: list[str]) -> list[str]:
    """Map deploy arguments to the `gradle deploy` command line (mapping only)."""
    tokens: list[str] = []
    passthrough: list[str] = []
    after_separator = False
    for arg in argv:
        if arg == "--dry-run":
            continue
        if after_separator:
            passthrough.append(arg)
        elif arg == "--":
            after_separator = True
        elif arg in FLAGS:
            tokens.append(arg[2:])
        elif arg.startswith("-"):
            passthrough.append(arg)
        else:
            tokens.append(arg)
    # Plain console: the rich progress bar hides compose lines.
    args = ["deploy", "--console=plain"]
    if tokens:
        args.append(f"-Pargs={' '.join(tokens)}")
    if passthrough:
        args.append(f"-Ppassthrough={' '.join(passthrough)}")
    # Build only the named apps (Docker-only names are ignored by the build).
    apps = [arg for arg in tokens if arg not in BARE_FLAGS]
    if apps:
        args.append(f"-Papps={','.join(apps)}")
    return args


def gradle_command() -> list[str]:
    """The repo wrapper when present (gradlew.bat on Windows, ./gradlew
    elsewhere), else `gradle` from PATH (the wrapper is local-only)."""
    wrapper = "gradlew.bat" if sys.platform == "win32" else "./gradlew"
    if os.path.exists(wrapper):
        return [wrapper]
    return ["gradle"]


TUNNEL_DEFAULT = "tcp://127.0.0.1:2375"
PROBE_TIMEOUT_SECONDS = 2
TUNNEL_UP_TIMEOUT_SECONDS = 120

DOCKER_DOWN = """error: remote Docker tunnel is down and could not be started.
  Bring it up (bash deploy/tunnel.sh up from WSL or git-bash),
  or pass --local to deploy locally."""

STORE_DOWN = """error: object-store forward is down and could not be started.
  The publish step needs S3_ENDPOINT reachable from this host. If a local store
  holds the port, stop it or move STORE_HOST_PORT (see deploy/README.md)."""


def tcp_open(host: str, port: int, timeout: float = PROBE_TIMEOUT_SECONDS) -> bool:
    """True when host:port accepts a TCP connection within the timeout."""
    try:
        with socket.create_connection((host, port), timeout=timeout):
            return True
    except OSError:
        return False


def split_endpoint(value: str, default_port: int) -> tuple[str, int]:
    """Split a tcp:// or http(s):// endpoint URL into host and port."""
    rest = value
    for scheme in ("tcp://", "http://", "https://"):
        if rest.startswith(scheme):
            rest = rest[len(scheme) :]
            break
    host, _, port = rest.partition(":")
    return host or "127.0.0.1", int(port) if port.isdigit() else default_port


def tunnel_endpoint() -> tuple[str, int]:
    """Docker tunnel host/port from DOCKER_TUNNEL, else the default."""
    return split_endpoint(os.environ.get("DOCKER_TUNNEL", TUNNEL_DEFAULT), 2375)


def read_dotenv(path: str) -> dict[str, str]:
    """Minimal KEY=VALUE read (blanks, # comments, first-= split only)."""
    values: dict[str, str] = {}
    try:
        # utf-8-sig drops a BOM: PowerShell's Set-Content writes one, and
        # without this the first key parses with a hidden prefix.
        with open(path, encoding="utf-8-sig") as handle:
            lines = handle.readlines()
    except OSError:
        return values
    for line in lines:
        stripped = line.strip()
        if not stripped or stripped.startswith("#") or "=" not in stripped:
            continue
        key, _, raw = stripped.partition("=")
        value = raw.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'":
            value = value[1:-1]
        values[key.strip()] = value
    return values


def is_loopback(host: str) -> bool:
    """True for hostnames that can only mean this machine."""
    return host in ("localhost", "127.0.0.1", "::1")


def store_endpoint() -> tuple[str, int] | None:
    """Host-side store endpoint from S3_ENDPOINT (deploy/.env, with a non-empty
    process value winning), or None for real AWS, which needs no forward."""
    endpoint = os.environ.get("S3_ENDPOINT", "")
    if not endpoint:
        endpoint = read_dotenv(os.path.join("deploy", ".env")).get("S3_ENDPOINT", "")
    if not endpoint:
        return None
    default_port = 443 if endpoint.startswith("https://") else 80
    return split_endpoint(endpoint, default_port)


def find_bash() -> list[str] | None:
    """bash argv prefix for the tunnel script, or None when bash is absent."""
    if shutil.which("bash"):
        return ["bash"]
    return None


def tunnel_up(timeout: int = TUNNEL_UP_TIMEOUT_SECONDS) -> bool:
    """Run tunnel.sh up (bounded) and report whether the docker port answers."""
    bash = find_bash()
    if bash is None:
        print(
            "error: cannot start the tunnel: no `bash` on PATH (git-bash or WSL).",
            file=sys.stderr,
        )
        return False
    try:
        # Forward slashes, always: the callee is bash, and a Windows
        # backslash path does not survive MSYS argument parsing (`\t`
        # becomes `t`, so deploy\tunnel.sh arrives as deploytunnel.sh).
        proc = subprocess.run(
            [*bash, "deploy/tunnel.sh", "up"],
            capture_output=True,
            text=True,
            timeout=timeout,
            check=False,
        )
    except (OSError, subprocess.TimeoutExpired) as exc:
        print(f"error: tunnel.sh up failed to complete: {exc}", file=sys.stderr)
        return False
    if proc.returncode != 0:
        tail = "\n".join(proc.stderr.strip().splitlines()[-4:])
        print(f"error: tunnel.sh up exited {proc.returncode}:\n{tail}", file=sys.stderr)
    host, port = tunnel_endpoint()
    return tcp_open(host, port)


def ensure_open(name: str, host: str, port: int) -> bool:
    """Probe host:port; when closed, heal once via tunnel.sh up and re-probe."""
    if tcp_open(host, port):
        return True
    print(f"==> {name} at {host}:{port} is down; starting the tunnel ...")
    if tunnel_up():
        return tcp_open(host, port)
    return False


def wants_remote(argv: list[str]) -> bool:
    """False when the run names its engine explicitly local, or pins one via
    DOCKER_HOST: Gradle owns validation there, so preflight stays out."""
    if "--local" in argv:
        return False
    if os.environ.get("DOCKER_HOST", ""):
        return False
    return os.environ.get("DEPLOY_TARGET", "auto").lower() != "local"


def wants_publish(argv: list[str]) -> bool:
    """True when this run publishes dists to the store (everything except down,
    status, and build-only; --no-build still publishes)."""
    return not any(flag in argv for flag in ("--down", "--status", "--build-only"))


def preflight(argv: list[str]) -> int:
    """Ensure the tunnel (and the store forward, when publishing) before Gradle
    boots. Returns 0, or 1 after printing the fix. A dead tunnel stops here,
    never halfway through a build or on the wrong engine."""
    if not wants_remote(argv):
        return 0
    host, port = tunnel_endpoint()
    if not ensure_open("remote Docker tunnel", host, port):
        print(DOCKER_DOWN, file=sys.stderr)
        return 1
    if wants_publish(argv):
        store = store_endpoint()
        if store is not None and not ensure_open("object-store forward", *store):
            print(STORE_DOWN, file=sys.stderr)
            return 1
    return 0


# ---- post-deploy verification ----
# A green compose up does not prove the gateway is serving the new bundle:
# stale service-worker caches and wrong-image deploys have shipped old code
# behind a successful deploy. After Gradle succeeds, fetch each deployed
# static app's index + bundle + service worker and compare against the
# local dist: same asset hash, same stamped SW version, and the build
# badge equals HEAD's rev-list count. DEPLOY_VERIFY=0 skips (offline runs).

VERIFY_ATTEMPTS = 5
VERIFY_RETRY_SECONDS = 2
VERIFY_TIMEOUT_SECONDS = 15
ASSET_PATTERN = re.compile(r"assets/index-[A-Za-z0-9_-]+\.js")
SW_VERSION_PATTERN = re.compile(r"const VERSION = '([^']+)'")


def load_catalog() -> list[dict]:
    """apps.json entries (dicts), or [] when the catalog is unreadable."""
    try:
        with open("apps.json", encoding="utf-8") as handle:
            catalog = json.load(handle)
        apps = catalog.get("apps", [])
        return apps if isinstance(apps, list) else []
    except (OSError, ValueError):
        return []


def resolve_catalog_app(token: str, catalog: list[dict]) -> dict | None:
    """Catalog entry for an id, alias, or folder token (apps/times-up/app)."""
    normalized = token.strip().strip("/")
    for entry in catalog:
        if not isinstance(entry, dict):
            continue
        ids = [entry.get("id", ""), *(entry.get("aliases") or [])]
        if normalized in ids:
            return entry
    return None


def find_dist(app_id: str) -> str | None:
    """Local dist directory for an app id, by the shapes the workspaces use."""
    candidates = [
        os.path.join("apps", app_id, "dist"),
        os.path.join("apps", app_id, "app", "dist"),
    ]
    for candidate in candidates:
        if os.path.isdir(candidate) and os.path.isfile(
            os.path.join(candidate, "index.html")
        ):
            return candidate
    return None


def local_asset_name(dist_dir: str) -> str | None:
    """Hashed JS entry name referenced by the local dist index, if any."""
    try:
        with open(os.path.join(dist_dir, "index.html"), encoding="utf-8") as handle:
            match = ASSET_PATTERN.search(handle.read())
        return match.group(0) if match else None
    except OSError:
        return None


def local_sw_version(dist_dir: str) -> str | None:
    """Stamped service-worker version in the local dist, if it ships one."""
    try:
        with open(os.path.join(dist_dir, "sw.js"), encoding="utf-8") as handle:
            match = SW_VERSION_PATTERN.search(handle.read())
        return match.group(1) if match else None
    except OSError:
        return None


def expected_build_number() -> str | None:
    """HEAD rev-list count (the badge baked into bundles), or None."""
    try:
        proc = subprocess.run(
            ["git", "rev-list", "--count", "HEAD"],
            capture_output=True,
            text=True,
            timeout=30,
            check=False,
        )
    except (OSError, subprocess.TimeoutExpired):
        return None
    value = proc.stdout.strip()
    return value if proc.returncode == 0 and value.isdigit() else None


def gateway_base_url(env_values: dict[str, str]) -> str:
    """Public gateway base: first TLS host over https, else local http."""
    hosts = (env_values.get("TLS_HOSTS") or "").replace(",", " ").split()
    if hosts:
        return f"https://{hosts[0]}"
    return "http://localhost"


def http_get(url: str, insecure: bool) -> str | None:
    """GET a URL as text; None on any failure."""
    try:
        context = ssl._create_unverified_context() if insecure else None
        request = urllib.request.Request(url, headers={"User-Agent": "deploy-verify"})
        with urllib.request.urlopen(
            request, timeout=VERIFY_TIMEOUT_SECONDS, context=context
        ) as response:
            if response.status != 200:
                return None
            return response.read().decode("utf-8", errors="replace")
    except (OSError, ssl.SSLError, urllib.error.URLError):
        return None


def verify_app(
    app: dict,
    base_url: str,
    build_number: str | None,
    fetch: Callable[[str, bool], str | None] = http_get,
) -> list[str]:
    """Failures for one deployed app: stale or missing bundle/SW/build badge."""
    failures: list[str] = []
    app_id = str(app.get("id", "?"))
    base_path = str(app.get("basePath") or "")
    if not base_path:
        return failures
    dist_dir = find_dist(app_id)
    if dist_dir is None:
        return [f"{app_id}: no local dist found to compare against"]
    insecure = base_url.startswith("https://")
    root = base_url.rstrip("/") + "/" + base_path.strip("/")
    index = None
    for _attempt in range(VERIFY_ATTEMPTS):
        index = fetch(root + "/", insecure)
        if index is not None:
            break
        time.sleep(VERIFY_RETRY_SECONDS)
    if index is None:
        return [f"{app_id}: index unreachable at {root}/"]
    served_match = ASSET_PATTERN.search(index)
    served_asset = served_match.group(0) if served_match else None
    local_asset = local_asset_name(dist_dir)
    if local_asset is None:
        return [f"{app_id}: local dist index references no hashed JS asset"]
    if served_asset != local_asset:
        stale = f"{app_id}: served asset {served_asset} != local {local_asset}"
        failures.append(stale + " (stale deploy?)")
        return failures
    if build_number is not None:
        bundle = fetch(f"{root}/{served_asset}", insecure)
        if bundle is None:
            failures.append(f"{app_id}: bundle fetch failed")
        elif f"#{build_number}" not in bundle:
            failures.append(
                f"{app_id}: bundle build badge is not #{build_number} (stale deploy?)"
            )
    expected_sw = local_sw_version(dist_dir)
    if expected_sw is not None:
        served_sw = fetch(f"{root}/sw.js", insecure)
        match = SW_VERSION_PATTERN.search(served_sw or "")
        served_version = match.group(1) if match else None
        if served_version != expected_sw:
            failures.append(
                f"{app_id}: served sw version {served_version} != local {expected_sw}"
            )
    return failures


def deploy_app_tokens(argv: list[str]) -> list[str]:
    """App-name tokens from the raw argv (before `--`), mirroring gradle_argv."""
    apps: list[str] = []
    for arg in argv:
        if arg == "--":
            break
        if arg in FLAGS or arg.startswith("-"):
            continue
        apps.append(arg)
    return apps


def verify_deployed(tokens: list[str], force_local: bool = False) -> int:
    """Post-deploy checks for the named apps (or every app with a dist)."""
    if os.environ.get("DEPLOY_VERIFY", "1") == "0":
        print("==> post-deploy verification skipped (DEPLOY_VERIFY=0)")
        return 0
    catalog = load_catalog()
    if not catalog:
        print(
            "warning: post-deploy verification skipped (apps.json unreadable)",
            file=sys.stderr,
        )
        return 0
    wanted: list[dict] = []
    for token in tokens:
        entry = resolve_catalog_app(token, catalog)
        if entry is not None and entry not in wanted:
            wanted.append(entry)
    if not tokens:
        wanted = [
            entry
            for entry in catalog
            if isinstance(entry, dict) and entry.get("basePath")
        ]
    env_values = read_dotenv(os.path.join("deploy", ".env"))
    base_url = "http://localhost" if force_local else gateway_base_url(env_values)
    build_number = expected_build_number()
    failures: list[str] = []
    for app in wanted:
        failures.extend(verify_app(app, base_url, build_number))
    if failures:
        for failure in failures:
            print(f"error: post-deploy verification: {failure}", file=sys.stderr)
        return 1
    print(f"==> post-deploy verification passed ({len(wanted)} app(s) at {base_url})")
    return 0


def should_verify(argv: list[str]) -> bool:
    """Verification runs after real deploys only (not down/status/build-only)."""
    return not any(
        flag in argv
        for flag in ("--down", "--status", "--build-only", "--dry-run", "--help", "-h")
    )


def main(argv: list[str]) -> int:
    """Print help, or preflight the tunnel and run the mapped Gradle deploy."""
    if any(arg in ("-h", "--help") for arg in argv):
        print(HELP)
        return 0
    args = gradle_argv(argv)
    command = [*gradle_command(), *args]
    if "--dry-run" in argv:
        print(" ".join(command))
        return 0
    if preflight(argv) != 0:
        return 1
    # gradlew.bat needs the shell on Windows; ./gradlew is a script elsewhere.
    code = subprocess.run(
        command, cwd=".", check=False, shell=sys.platform == "win32"
    ).returncode
    if code != 0 or not should_verify(argv):
        return code
    apps = deploy_app_tokens(argv)
    force_local = (
        "--local" in argv or os.environ.get("DEPLOY_TARGET", "auto").lower() == "local"
    )
    return verify_deployed(apps, force_local=force_local) or code


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
