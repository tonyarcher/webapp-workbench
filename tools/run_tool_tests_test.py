"""Unit tests for the flag-driven tool test runner's input parsing."""

from __future__ import annotations

import json
import unittest
from unittest.mock import patch

from tools.run_tool_tests import changed_files


class ChangedFilesTest(unittest.TestCase):
    def test_missing_env_is_empty(self) -> None:
        with patch.dict("os.environ", {}, clear=True):
            self.assertEqual(changed_files(), [])

    def test_reads_json_list_from_env(self) -> None:
        value = json.dumps(["tools/pre_push.py", "package-lock.json"])
        with patch.dict("os.environ", {"VERIFY_CHANGED_FILES": value}):
            self.assertEqual(
                changed_files(), ["tools/pre_push.py", "package-lock.json"]
            )

    def test_ignores_malformed_env(self) -> None:
        with patch.dict("os.environ", {"VERIFY_CHANGED_FILES": "not json"}):
            self.assertEqual(changed_files(), [])


if __name__ == "__main__":
    unittest.main()
