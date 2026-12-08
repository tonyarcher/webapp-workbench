"""Baseball base-path coordinates stay in sync across two files.

Run: python3 -m unittest discover -s tools -t . -p "*_test.py".
Only stdlib is used.
"""

from __future__ import annotations

import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PATH = ROOT / "apps/baseball/src/local-game/box-score/scorebook-path.ts"
GRID = ROOT / "apps/baseball/src/widgets/scorebook/baseball-scorebook-grid.ts"

POINTS = re.compile(r"(\d):\s*\{\s*x:\s*(\d+),\s*y:\s*(\d+)\s*\}")


def read_points() -> dict[int, tuple[int, int]]:
    """Base index to (x, y) from the pure path table."""
    return {
        int(b): (int(x), int(y))
        for b, x, y in POINTS.findall(PATH.read_text(encoding="utf-8"))
    }


def read_axis(kind: str) -> dict[int, int]:
    """Base index to coordinate from basePointX or basePointY in the grid.

    The grid delegates to SCOREBOOK_BASE_POINTS, so bases 1-3 read from the
    shared table and the fallback constant must equal the home point (base 4).
    """
    axis = "x" if kind.endswith("X") else "y"
    text = GRID.read_text(encoding="utf-8")
    start = text.index(f"function {kind}(")
    segment = text[start : text.index("\n}", start)]
    match = re.search(rf"SCOREBOOK_BASE_POINTS\[base\]\?\.{axis} \?\? (\w+)", segment)
    assert match is not None
    const = re.search(rf"const {match.group(1)} = (\d+);", text)
    assert const is not None
    points = read_points()
    index = 0 if axis == "x" else 1
    cases = {base: points[base][index] for base in (1, 2, 3)}
    cases[4] = int(const.group(1))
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
