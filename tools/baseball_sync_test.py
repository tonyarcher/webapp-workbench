"""Baseball base-path coordinates stay in sync across two files.

Run: python3 -m unittest discover -s tools -t . -p "*_test.py".
Only stdlib is used.
"""

from __future__ import annotations

import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PATH = ROOT / "apps/baseball/src/local-game/scorebook-path.ts"
GRID = ROOT / "apps/baseball/src/widgets/scorebook/baseball-scorebook-grid.ts"

POINTS = re.compile(r"(\d):\s*\{\s*x:\s*(\d+),\s*y:\s*(\d+)\s*\}")
CASE = re.compile(r"case\s+(\d):\s*return\s+(\d+);")


def read_points() -> dict[int, tuple[int, int]]:
    """Base index to (x, y) from the pure path table."""
    return {
        int(b): (int(x), int(y))
        for b, x, y in POINTS.findall(PATH.read_text(encoding="utf-8"))
    }


def read_axis(kind: str) -> dict[int, int]:
    """Base index to coordinate from basePointX or basePointY in the grid."""
    text = GRID.read_text(encoding="utf-8")
    start = text.index(f"{kind}(base")
    end = text.index("}", text.index("default:", start))
    cases = {int(b): int(v) for b, v in CASE.findall(text[start:end])}
    match = re.search(r"default:\s*return\s+(\d+);", text[start:end])
    assert match is not None
    default = int(match.group(1))
    cases[4] = default
    return cases


class BaseballSyncTest(unittest.TestCase):
    def test_path_matches_grid(self) -> None:
        """The grid arc endpoints match the path table for bases 1-4."""
        points = read_points()
        xs = read_axis("basePointX")
        ys = read_axis("basePointY")
        self.assertEqual({1, 2, 3, 4}, set(points))
        for base in (1, 2, 3, 4):
            self.assertEqual(points[base], (xs[base], ys[base]))


if __name__ == "__main__":
    unittest.main()
