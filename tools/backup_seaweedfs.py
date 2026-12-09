#!/usr/bin/env python3
"""Back up the SeaweedFS S3 volume to a local tarball.

Read-only against the volume: a throwaway alpine container mounts it
read-only and streams a tar.gz at gzip -9 to stdout, which this script
writes to a local file in binary mode. The max level pays on the
uncompressed published assets and volume metadata; stored Times Up
bodies are already gzip objects and barely shrink further. Nothing on
the store is created, modified, or deleted, and no container of the
running stack is touched.

Why a helper container instead of `docker cp` or an exec into the store:
the store process is the one thing that must not be disturbed mid-backup,
`docker cp` off a live container races its writes, and a bind mount of a
host directory does not work through the SSH tunnel (the daemon cannot
see this machine's filesystem). Tar-to-stdout through the Docker API is
the path that works identically local and remote.

Restore (destroys the target volume's current contents first):
  docker run --rm -i -v deploy_seaweedfs-data:/data alpine \\
      sh -c 'rm -rf /data/* /data/.[!.]* 2>/dev/null; tar -xzf - -C /data' \\
      < seaweedfs-backup-YYYYMMDD.tar.gz

Run: python tools/backup_seaweedfs.py [--volume NAME] [--out PATH]
                                         [--docker-host HOST] [--image IMAGE]
Env: DOCKER_HOST is the default daemon address when --docker-host is
     omitted; the deploy tunnel is tcp://127.0.0.1:2375.
"""

from __future__ import annotations

import argparse
import os
import subprocess
import sys
import tarfile
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path

DEFAULT_VOLUME = "deploy_seaweedfs-data"
DEFAULT_IMAGE = "alpine"
DEFAULT_DOCKER_HOST = "tcp://127.0.0.1:2375"


@dataclass(frozen=True)
class BackupConfig:
    """One backup run: which volume, which daemon, where the tarball goes."""

    volume: str
    image: str
    docker_host: str
    out: Path


def parse_args() -> BackupConfig:
    """Build the config from flags, falling back to DOCKER_HOST then the tunnel."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--volume", default=DEFAULT_VOLUME, help="volume to back up")
    parser.add_argument("--image", default=DEFAULT_IMAGE, help="helper image with tar")
    parser.add_argument(
        "--docker-host",
        default=os.environ.get("DOCKER_HOST", DEFAULT_DOCKER_HOST),
        help="daemon address (default: $DOCKER_HOST or the deploy tunnel)",
    )
    today = datetime.now(UTC).strftime("%Y%m%d")
    parser.add_argument(
        "--out",
        type=Path,
        default=Path(f"seaweedfs-backup-{today}.tar.gz"),
        help="local tarball path to write",
    )
    args = parser.parse_args()
    return BackupConfig(
        volume=args.volume,
        image=args.image,
        docker_host=args.docker_host,
        out=args.out,
    )


def docker_env(config: BackupConfig) -> dict[str, str]:
    """Environment for docker CLI calls, with the chosen daemon pinned."""
    return {**os.environ, "DOCKER_HOST": config.docker_host}


def report_volume_size(config: BackupConfig) -> None:
    """Print the volume size from inside a helper, so a huge backup is no surprise."""
    result = subprocess.run(
        [
            "docker",
            "run",
            "--rm",
            "-v",
            f"{config.volume}:/data:ro",
            config.image,
            "du",
            "-sh",
            "/data",
        ],
        env=docker_env(config),
        capture_output=True,
        text=True,
        timeout=600,
        check=False,
    )
    if result.returncode != 0:
        raise SystemExit(f"du failed on {config.volume}: {result.stderr.strip()}")
    print(result.stdout.strip())


def stream_backup(config: BackupConfig) -> int:
    """Stream the volume tarball to the output path; return its byte size."""
    config.out.parent.mkdir(parents=True, exist_ok=True)
    with config.out.open("wb") as handle:
        result = subprocess.run(
            [
                "docker",
                "run",
                "--rm",
                "-v",
                f"{config.volume}:/data:ro",
                config.image,
                "sh",
                "-c",
                "set -o pipefail; tar -cf - -C /data . | gzip -9",
            ],
            env=docker_env(config),
            stdout=handle,
            stderr=subprocess.PIPE,
            timeout=7200,
            check=False,
        )
    if result.returncode != 0:
        detail = result.stderr.decode("utf-8", errors="replace").strip()
        raise SystemExit(f"tar failed on {config.volume}: {detail}")
    return config.out.stat().st_size


def verify_archive(path: Path) -> int:
    """Count members of the finished tarball; a truncated stream fails here."""
    if path.stat().st_size == 0:
        # A tunnelled docker run can return exit 0 with an empty stdout
        # stream; fail loudly instead of treating that as a backup.
        raise SystemExit(f"backup produced no bytes at {path}; stream truncated")
    with tarfile.open(path, "r:gz") as archive:
        return sum(1 for _ in archive)


def main() -> int:
    """Run size report, backup, and archive verification in that order."""
    config = parse_args()
    print(f"backing up volume {config.volume} via {config.docker_host}")
    report_volume_size(config)
    size = stream_backup(config)
    members = verify_archive(config.out)
    print(f"wrote {config.out} ({size} bytes, {members} members)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
