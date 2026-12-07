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


class TypeAndProjectSelectionTest(unittest.TestCase):
    def test_selected_types_default_all(self) -> None:
        self.assertEqual(
            update_versions.selected_types(None), list(update_versions.ALL_TYPES)
        )

    def test_selected_types_comma_and_dedupe(self) -> None:
        self.assertEqual(
            update_versions.selected_types(["python,docker", "python"]),
            ["python", "docker"],
        )

    def test_selected_types_unknown_raises(self) -> None:
        with self.assertRaises(SystemExit):
            update_versions.selected_types(["bogus"])

    def test_app_ids_include_root(self) -> None:
        ids = update_versions.app_ids(update_versions.ROOT)
        self.assertIn("root", ids)
        self.assertIn("times-up", ids)
        self.assertIn("times-up-api", ids)

    def test_selected_projects_default_none(self) -> None:
        self.assertIsNone(update_versions.selected_projects(update_versions.ROOT, None))

    def test_selected_projects_unknown_raises(self) -> None:
        with self.assertRaises(SystemExit):
            update_versions.selected_projects(update_versions.ROOT, ["nope"])

    def test_selected_projects_comma(self) -> None:
        self.assertEqual(
            update_versions.selected_projects(
                update_versions.ROOT, ["times-up,times-up-api"]
            ),
            {"times-up", "times-up-api"},
        )


class DockerTagTest(unittest.TestCase):
    def test_parse_tag(self) -> None:
        self.assertEqual(
            update_versions._parse_tag("1.30.5-alpine"), ("", (1, 30, 5), "-alpine")
        )
        self.assertEqual(update_versions._parse_tag("v1.20.0"), ("v", (1, 20, 0), ""))
        self.assertEqual(
            update_versions._parse_tag("18-alpine"), ("", (18,), "-alpine")
        )
        self.assertEqual(update_versions._parse_tag("latest"), ("", (), "latest"))

    def test_image_refs_in_text(self) -> None:
        text = "FROM nginx:1.30.5-alpine\nCOPY x y\nFROM eclipse-temurin:27-jre AS x\n"
        refs = update_versions._image_refs_in_text(text)
        self.assertEqual(refs[0][1:], ("nginx", "1.30.5-alpine"))
        self.assertEqual(refs[1][1:], ("eclipse-temurin", "27-jre"))

    def test_replace_image_tag(self) -> None:
        text = "FROM nginx:1.30.5-alpine\nimage: nginx:1.30.5-alpine\n"
        out = update_versions.replace_image_tag(
            text, "nginx", "1.30.5-alpine", "1.30.6-alpine"
        )
        self.assertEqual(out, "FROM nginx:1.30.6-alpine\nimage: nginx:1.30.6-alpine\n")

    def test_latest_docker_tag_picks_highest_matching(self) -> None:
        payload = {
            "results": [
                {"name": "1.30.6-alpine"},
                {"name": "1.31.0-alpine"},
                {"name": "1.31.0"},
                {"name": "2.0.0-alpine"},
                {"name": "latest"},
            ],
            "next": None,
        }
        with mock.patch.object(update_versions, "fetch_json", return_value=payload):
            # same component count (3) and same suffix; stays in same major and same
            # even/odd minor lane (1.30.x stable does not jump to 1.31.x mainline).
            self.assertEqual(
                update_versions.latest_docker_tag("nginx", "1.30.5-alpine"),
                "1.30.6-alpine",
            )

    def test_latest_docker_tag_keeps_major_shape(self) -> None:
        payload = {
            "results": [{"name": "28-jre"}, {"name": "27.0.1-jre"}, {"name": "latest"}],
            "next": None,
        }
        with mock.patch.object(update_versions, "fetch_json", return_value=payload):
            # 27-jre has 1 numeric component, so only 28-jre matches shape; but major
            # jumps are blocked for safety.
            self.assertEqual(
                update_versions.latest_docker_tag("eclipse-temurin", "27-jre"),
                "27-jre",
            )

    def test_latest_docker_tag_blocks_major_jump(self) -> None:
        payload = {
            "results": [
                {"name": "19-alpine"},
                {"name": "18.1-alpine"},
                {"name": "latest"},
            ],
            "next": None,
        }
        with mock.patch.object(update_versions, "fetch_json", return_value=payload):
            self.assertEqual(
                update_versions.latest_docker_tag("postgres", "18-alpine"),
                "18-alpine",
            )


class NpmBumpTest(unittest.TestCase):
    def test_bump_npm_reports_and_applies(self) -> None:
        import json
        import tempfile
        from pathlib import Path

        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            (root / "apps.json").write_text('{"apps":[]}', encoding="utf-8")
            pkg = root / "package.json"
            pkg.write_text(
                json.dumps(
                    {
                        "name": "x",
                        "devDependencies": {
                            "left-pad": "~1.0.0",
                            "local": "workspace:*",
                        },
                    }
                ),
                encoding="utf-8",
            )
            with mock.patch.object(update_versions, "latest_npm", return_value="1.2.0"):
                lines = update_versions.bump_npm(root, apply=False, files=[pkg])
            self.assertTrue(
                any("left-pad" in line and "1.2.0" in line for line in lines)
            )
            # workspace:* untouched
            self.assertFalse(any("local" in line for line in lines))
            # apply
            with mock.patch.object(update_versions, "latest_npm", return_value="1.2.0"):
                update_versions.bump_npm(root, apply=True, files=[pkg])
            data = json.loads(pkg.read_text(encoding="utf-8"))
            self.assertEqual(data["devDependencies"]["left-pad"], "~1.2.0")
            self.assertEqual(data["devDependencies"]["local"], "workspace:*")


class ProjectMappingTest(unittest.TestCase):
    def test_project_dockerfiles_filters_by_project(self) -> None:
        # use real repo layout
        root = update_versions.ROOT
        files = update_versions.project_dockerfiles(root, {"times-up-api"})
        names = [p.as_posix() for p in files]
        self.assertTrue(
            any(n.endswith("deploy/times-up-api/Dockerfile") for n in names)
        )
        self.assertFalse(any(n.endswith("deploy/radio-api/Dockerfile") for n in names))

    def test_project_dockerfiles_root_includes_shared(self) -> None:
        root = update_versions.ROOT
        files = update_versions.project_dockerfiles(root, {"root"})
        names = [p.as_posix() for p in files]
        self.assertTrue(any(n.endswith("deploy/gateway/Dockerfile") for n in names))
        self.assertFalse(
            any(n.endswith("deploy/times-up-api/Dockerfile") for n in names)
        )


if __name__ == "__main__":
    unittest.main()
