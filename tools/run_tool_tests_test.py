"""Unit tests for the flag-driven tool test runner's input parsing."""

from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from tools.run_tool_tests import changed_files


class ChangedFilesTest(unittest.TestCase):
    def test_missing_env_is_empty(self) -> None:
        with patch.dict("os.environ", {}, clear=True):
            self.assertEqual(changed_files(), [])

    def test_reads_json_list_from_env(self) -> None:
        value = json.dumps(["tools/pre_push.py", "package-lock.json"])
        with patch.dict(
            "os.environ",
            {"VERIFY_CHANGED_FILES": value, "VERIFY_CHANGED_FILES_FILE": ""},
        ):
            self.assertEqual(
                changed_files(), ["tools/pre_push.py", "package-lock.json"]
            )

    def test_reads_json_list_from_file_env(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "changed.json"
            path.write_text(json.dumps(["tools/pre_push.py"]), encoding="utf-8")
            with patch.dict(
                "os.environ", {"VERIFY_CHANGED_FILES_FILE": str(path)}, clear=True
            ):
                self.assertEqual(changed_files(), ["tools/pre_push.py"])

    def test_ignores_malformed_env(self) -> None:
        with patch.dict(
            "os.environ",
            {"VERIFY_CHANGED_FILES": "not json", "VERIFY_CHANGED_FILES_FILE": ""},
        ):
            self.assertEqual(changed_files(), [])


if __name__ == "__main__":
    unittest.main()
