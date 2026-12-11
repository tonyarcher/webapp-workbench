"""Unit tests for the pre-push gate's pure mapping (no subprocesses run)."""

from __future__ import annotations

import io
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

from tools.pre_push import (
    affected_workspaces,
    all_tool_test_modules,
    api_services_for_files,
    build_inputs_changed,
    kotlin_test_classes,
    ordered_workspaces,
    ref_range,
    tool_test_modules,
    workspace_of,
)

ROOT = Path(__file__).resolve().parent.parent


class WorkspaceOfTest(unittest.TestCase):
    def test_times_up_app_file_maps_to_workspace_name(self) -> None:
        found = workspace_of(
            "apps/times-up/app/src/web-components/app-shell/app-shell.ts"
        )
        assert found is not None
        name, directory = found
        self.assertEqual(name, "times-up")
        self.assertEqual(directory, ROOT / "apps" / "times-up" / "app")

    def test_tool_file_maps_to_no_workspace(self) -> None:
        self.assertIsNone(workspace_of("tools/pre_push.py"))

    def test_root_manifest_maps_to_no_workspace(self) -> None:
        self.assertIsNone(workspace_of("package.json"))


class ApiServicesTest(unittest.TestCase):
    def test_api_file_maps_to_service(self) -> None:
        self.assertEqual(
            api_services_for_files(
                ["apps/times-up/api/src/main/kotlin/timesupapi/poller/FeedPoller.kt"]
            ),
            ["times-up-api"],
        )

    def test_client_file_maps_to_no_service(self) -> None:
        self.assertEqual(api_services_for_files(["apps/times-up/app/src/main.ts"]), [])


class AffectedWorkspacesTest(unittest.TestCase):
    def test_shared_client_change_affects_consumers(self) -> None:
        result = affected_workspaces(["apps/user/client/src/index.ts"])
        self.assertIn("user-client", result)
        self.assertIn("times-up", result)
        self.assertIn("@stock-game/app", result)

    def test_consumers_run_after_their_library(self) -> None:
        order = ordered_workspaces({"user-client", "times-up"})
        self.assertLess(order.index("user-client"), order.index("times-up"))

    def test_build_inputs_trigger_full_gradle_catalog_checks(self) -> None:
        self.assertTrue(build_inputs_changed(["apps.json"]))
        self.assertTrue(build_inputs_changed(["buildSrc/src/main/kotlin/Foo.kt"]))
        self.assertFalse(build_inputs_changed(["apps/times-up/app/src/main.ts"]))

    def test_tool_tests_are_scoped_to_changed_tool_sources(self) -> None:
        self.assertEqual(tool_test_modules(["package-lock.json"]), [])
        self.assertEqual(tool_test_modules(["apps/clipstack/src/main.ts"]), [])
        self.assertEqual(
            tool_test_modules(["tools/pre_push.py"]), ["tools.pre_push_test"]
        )
        self.assertEqual(
            tool_test_modules(["tools/verify.py", "tools/verify_test.py"]),
            ["tools.verify_test"],
        )

    def test_tool_without_companion_finds_tests_that_import_it(self) -> None:
        modules = tool_test_modules(["tools/doc_claims.py"])
        self.assertIn("tools.docs_test", modules)

    def test_module_prefix_does_not_count_as_covering_test(self) -> None:
        self.assertEqual(tool_test_modules(["tools/doc.py"]), all_tool_test_modules())

    def test_uncovered_tool_falls_back_to_full_tool_suite(self) -> None:
        self.assertEqual(
            tool_test_modules(["tools/new_tool.py"]),
            all_tool_test_modules(),
        )


class RefRangeTest(unittest.TestCase):
    def test_branch_push_yields_remote_to_local(self) -> None:
        line = "refs/heads/main abc123 refs/heads/main def456\n"
        with patch.object(sys, "stdin", io.StringIO(line)):
            self.assertEqual(ref_range(), [("abc123", "def456")])

    def test_tty_stdin_yields_no_range(self) -> None:
        class Tty(io.StringIO):
            def isatty(self) -> bool:
                return True

        with patch.object(sys, "stdin", Tty("")):
            self.assertEqual(ref_range(), [])

    def test_garbage_lines_are_ignored(self) -> None:
        with patch.object(sys, "stdin", io.StringIO("not a ref\n")):
            self.assertEqual(ref_range(), [])


if __name__ == "__main__":
    unittest.main()


class KotlinTestClassesTest(unittest.TestCase):
    def test_changed_test_file_maps_to_its_class(self) -> None:
        result = kotlin_test_classes(
            [
                "apps/times-up/api/src/test/kotlin/timesupapi/interests/InterestDecayTest.kt"
            ],
            "times-up-api",
        )
        self.assertEqual(result, ["timesupapi.interests.InterestDecayTest"])

    def test_changed_main_file_finds_referencing_tests(self) -> None:
        result = kotlin_test_classes(
            [
                "apps/times-up/api/src/main/kotlin/timesupapi/interests/InterestService.kt"
            ],
            "times-up-api",
        )
        self.assertIn("timesupapi.interests.InterestDecayTest", result)

    def test_non_kotlin_change_scopes_to_nothing(self) -> None:
        result = kotlin_test_classes(
            [
                "apps/times-up/api/src/main/resources/db/migration/V68__interest_decay_anchor.sql"
            ],
            "times-up-api",
        )
        self.assertEqual(result, [])
