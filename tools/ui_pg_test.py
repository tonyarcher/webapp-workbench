"""No Node Postgres client in UI trees.

Run: python3 -m unittest discover -s tools -t . -p "*_test.py".
Only stdlib is used.
"""

from __future__ import annotations

import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PG = re.compile(r"""from\s+['"]pg['"]|require\s*\(\s*['"]pg['"]""")
SKIP = frozenset({".git", "build", "coverage", "dist", "node_modules", "out", "target"})


def ui_files() -> list[Path]:
    """TypeScript files outside API services."""
    out: list[Path] = []
    for path in ROOT.rglob("*.ts"):
        rel = path.relative_to(ROOT)
        if SKIP & set(rel.parts):
            continue
        if "api" in rel.parts:
            continue
        out.append(path)
    return out


class UiPgTest(unittest.TestCase):
    def test_no_pg_import_in_ui(self) -> None:
        """UI code talks to its API over HTTP, never to Postgres."""
        hits = [
            p.relative_to(ROOT).as_posix()
            for p in ui_files()
            if PG.search(p.read_text(encoding="utf-8", errors="replace"))
        ]
        self.assertEqual([], hits)


if __name__ == "__main__":
    unittest.main()
