"""Run the tools' unittest modules, optionally only the ones for changed code.

Usage:
    python3 tools/run_tool_tests.py
    python3 tools/run_tool_tests.py --changed   # reads VERIFY_CHANGED_FILES

--changed is what pre_push.py uses so a push of a single tool does not run
every repo-wide guard. The full suite still runs in CI via `npm test`.
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from tools.pre_push import tool_test_modules  # noqa: E402


def changed_files() -> list[str]:
    raw = ""
    file_env = os.environ.get("VERIFY_CHANGED_FILES_FILE")
    if file_env:
        try:
            raw = Path(file_env).read_text(encoding="utf-8")
        except OSError:
            raw = ""
    if not raw:
        raw = os.environ.get("VERIFY_CHANGED_FILES", "")
    if not raw:
        return []
    try:
        value = json.loads(raw)
    except ValueError:
        return []
    return (
        [name for name in value if isinstance(name, str)]
        if isinstance(value, list)
        else []
    )


def main() -> int:
    changed = "--changed" in sys.argv[1:]
    if not changed:
        return subprocess.run(
            [
                sys.executable,
                "-m",
                "unittest",
                "discover",
                "-s",
                "tools",
                "-t",
                ".",
                "-p",
                "*_test.py",
            ],
            cwd=ROOT,
            check=False,
        ).returncode

    files = changed_files()
    if not files:
        print("tool tests: --changed got no VERIFY_CHANGED_FILES; nothing to run")
        return 0
    modules = tool_test_modules(files)
    if not modules:
        print("tool tests: no changed tool sources; nothing to run")
        return 0
    print(f"tool tests: {' '.join(modules)}")
    return subprocess.run(
        [sys.executable, "-m", "unittest", *modules], cwd=ROOT, check=False
    ).returncode


if __name__ == "__main__":
    sys.exit(main())
