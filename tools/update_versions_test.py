"""Tests for update_versions pin rewriting. No network: fetchers stay out.

Run: python3 -m unittest discover -s tools -t . -p "*_test.py".
Only stdlib is used.
"""

from __future__ import annotations

import unittest
from unittest import mock

from tools import update_versions


class CiPinsTest(unittest.TestCase):
    def test_parse_pinned_and_bare(self) -> None:
        text = (
            "run: python -m pip install --upgrade pip ruff==0.17.6 ty yamllint "
            "sqlfluff==4.3.0\n"
        )
        self.assertEqual(
            update_versions.ci_python_pins(text),
            {"ruff": "0.17.6", "ty": "", "yamllint": "", "sqlfluff": "4.3.0"},
        )

    def test_latest_pypi_reads_info_version(self) -> None:
        fake = {"info": {"version": "1.2.3"}}
        with mock.patch.object(update_versions, "fetch_json", return_value=fake):
            self.assertEqual(update_versions.latest_pypi("ruff"), "1.2.3")

    def test_replace_pins_pinned_and_bare(self) -> None:
        text = "run: python -m pip install --upgrade pip ruff==0.17.6 ty yamllint\n"
        updated = update_versions.replace_ci_pins(
            text, {"ruff": "0.18.0", "ty": "1.2.0"}
        )
        self.assertIn("ruff==0.18.0", updated)
        self.assertIn("ty==1.2.0", updated)
        self.assertNotIn("0.17.6", updated)


class GradleTest(unittest.TestCase):
    def test_version_roundtrip(self) -> None:
        text = "distributionUrl=https\\://services.gradle.org/distributions/gradle-9.9.3-bin.zip\n"
        self.assertEqual(update_versions.gradle_version(text), "9.9.3")
        updated = update_versions.replace_gradle_version(text, "9.9.4")
        self.assertEqual(update_versions.gradle_version(updated), "9.9.4")

    def test_sha_rewrite_only_when_present(self) -> None:
        text = "distributionSha256sum=abc\n"
        self.assertEqual(
            update_versions.replace_gradle_sha(text, "def"),
            "distributionSha256sum=def\n",
        )
        self.assertEqual(
            update_versions.replace_gradle_sha("other=1\n", "def"), "other=1\n"
        )


class TypescriptTest(unittest.TestCase):
    def test_rewrite_preserves_prefix(self) -> None:
        exact, _ = update_versions.rewrite_typescript(
            '{"typescript": "7.0.2"}', "7.1.0"
        )
        self.assertEqual(exact, '{"typescript": "7.1.0"}')
        tilde, count = update_versions.rewrite_typescript(
            '{"typescript": "~7.0.2"}', "7.1.0"
        )
        self.assertEqual(tilde, '{"typescript": "~7.1.0"}')
        self.assertEqual(count, 1)

    def test_no_typescript_is_untouched(self) -> None:
        updated, count = update_versions.rewrite_typescript('{"name": "x"}', "7.1.0")
        self.assertEqual(count, 0)
        self.assertEqual(updated, '{"name": "x"}')


class ActionsTest(unittest.TestCase):
    def test_refs_deduped_first_seen(self) -> None:
        text = (
            "- uses: actions/checkout@v7\n"
            "- uses: actions/cache@v4\n"
            "- uses: actions/cache@v4\n"
        )
        self.assertEqual(
            update_versions.action_refs(text),
            [("actions/checkout", 7), ("actions/cache", 4)],
        )

    def test_refs_include_nested_repo_path(self) -> None:
        text = "- uses: gradle/actions/setup-gradle@v6\n"
        self.assertEqual(
            update_versions.action_refs(text),
            [("gradle/actions/setup-gradle", 6)],
        )

    def test_latest_action_major_uses_repo_prefix(self) -> None:
        seen: list[str] = []

        def fake_fetch(url: str) -> dict[str, object]:
            seen.append(url)
            return {"tag_name": "v6.4.1"}

        with mock.patch.object(update_versions, "fetch_json", side_effect=fake_fetch):
            major = update_versions.latest_action_major("gradle/actions/setup-gradle")
        self.assertEqual(major, 6)
        self.assertEqual(
            seen, ["https://api.github.com/repos/gradle/actions/releases/latest"]
        )

    def test_replace_bumps_major(self) -> None:
        text = "- uses: actions/cache@v4\n- uses: actions/checkout@v7\n"
        updated = update_versions.replace_action_refs(text, {"actions/cache": 6})
        self.assertIn("actions/cache@v6", updated)
        self.assertIn("actions/checkout@v7", updated)


if __name__ == "__main__":
    unittest.main()
