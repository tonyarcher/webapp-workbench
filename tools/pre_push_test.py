"""Unit tests for the pre-push gate's pure mapping (no subprocesses run)."""

from __future__ import annotations

import contextlib
import io
import sys
import threading
import unittest
from pathlib import Path
from unittest.mock import patch

from tools.pre_push import (
    affected_workspaces,
    all_tool_test_modules,
    api_services_for_files,
    build_inputs_changed,
    cap_scoped_classes,
    execute_steps,
    kotlin_test_classes,
    manifest_fields_changed,
    ordered_workspaces,
    ref_range,
    run_steps_parallel,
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

    def test_lockfile_alone_seeds_no_workspaces(self) -> None:
        self.assertEqual(affected_workspaces(["package-lock.json"]), {})

    def test_build_inputs_trigger_full_gradle_catalog_checks(self) -> None:
        self.assertTrue(build_inputs_changed(["buildSrc/src/main/kotlin/Foo.kt"]))
        self.assertTrue(build_inputs_changed(["settings.gradle.kts"]))
        self.assertTrue(build_inputs_changed(["build.gradle.kts"]))
        # Catalog/manifest changes are scoped by their own steps instead:
        # apps.json gets a cheap projects evaluation, manifest changes are
        # diffed field-wise in root_manifest_affects_all.
        self.assertFalse(build_inputs_changed(["apps.json"]))
        self.assertFalse(build_inputs_changed(["package.json"]))
        self.assertFalse(build_inputs_changed(["package-lock.json"]))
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


class ScopedClassCapTest(unittest.TestCase):
    def test_at_cap_is_preserved(self) -> None:
        classes = [f"com.example.T{i}" for i in range(100)]
        self.assertEqual(cap_scoped_classes(classes), classes)

    def test_over_cap_falls_back_to_full_suite(self) -> None:
        classes = [f"com.example.T{i}" for i in range(101)]
        self.assertEqual(cap_scoped_classes(classes), [])


class ParallelStepsTest(unittest.TestCase):
    """Bounded concurrency, ordered failure, pending steps cancelled."""

    def _steps(
        self, labels: list[str]
    ) -> list[list[tuple[str, list[str], Path, dict[str, str] | None]]]:
        return [[(label, [label], ROOT, None)] for label in labels]

    def test_all_succeed_within_worker_bound(self) -> None:
        active = [0]
        peak = [0]
        done: list[str] = []
        lock = threading.Lock()
        barrier = threading.Barrier(2)

        def runner(argv: list[str], cwd: Path, env: dict[str, str] | None) -> int:
            with lock:
                active[0] += 1
                peak[0] = max(peak[0], active[0])
            barrier.wait(timeout=5)
            with lock:
                active[0] -= 1
                done.append(argv[0])
            return 0

        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            failed = run_steps_parallel(
                self._steps(["a", "b", "c", "d"]), runner=runner, workers=2
            )
        self.assertIsNone(failed)
        self.assertIn("fastest first", out.getvalue())
        self.assertEqual(sorted(done), ["a", "b", "c", "d"])
        self.assertLessEqual(peak[0], 2)
        self.assertGreaterEqual(peak[0], 2)

    def test_failure_cancels_pending_steps(self) -> None:
        calls: list[str] = []

        def runner(argv: list[str], cwd: Path, env: dict[str, str] | None) -> int:
            calls.append(argv[0])
            return 1 if argv[0] == "b" else 0

        failed = run_steps_parallel(
            self._steps(["a", "b", "c", "d"]), runner=runner, workers=1
        )
        self.assertEqual(failed, "b")
        self.assertEqual(calls, ["a", "b"])

    def test_slow_first_failure_beats_skipped_sibling(self) -> None:
        release = threading.Event()
        calls: list[str] = []

        def runner(argv: list[str], cwd: Path, env: dict[str, str] | None) -> int:
            label = argv[0]
            calls.append(label)
            if label == "slow-first":
                release.wait(timeout=5)
                return 1
            if label == "fast-second":
                return 1
            return 0

        threading.Timer(0.3, release.set).start()
        steps = self._steps(["slow-first", "fast-second", "skipped"])
        failed = run_steps_parallel(steps, runner=runner, workers=2)
        self.assertEqual(failed, "slow-first")
        self.assertNotIn("skipped", calls)

    def test_chain_steps_run_sequentially(self) -> None:
        events: list[tuple[str, str]] = []
        lock = threading.Lock()

        def runner(argv: list[str], cwd: Path, env: dict[str, str] | None) -> int:
            with lock:
                events.append(("start", argv[0]))
            with lock:
                events.append(("end", argv[0]))
            return 0

        chains: list[list[tuple[str, list[str], Path, dict[str, str] | None]]] = [
            [
                ("ws-build", ["ws-build"], ROOT, None),
                ("ws-test", ["ws-test"], ROOT, None),
            ],
            [("other", ["other"], ROOT, None)],
        ]
        failed = run_steps_parallel(chains, runner=runner, workers=2)
        self.assertIsNone(failed)
        self.assertLess(
            events.index(("end", "ws-build")), events.index(("start", "ws-test"))
        )

    def test_chain_stops_at_its_first_failure(self) -> None:
        calls: list[str] = []

        def runner(argv: list[str], cwd: Path, env: dict[str, str] | None) -> int:
            calls.append(argv[0])
            return 1 if argv[0] == "fail" else 0

        chains: list[list[tuple[str, list[str], Path, dict[str, str] | None]]] = [
            [
                ("ok", ["ok"], ROOT, None),
                ("fail", ["fail"], ROOT, None),
                ("must-not-run", ["must-not-run"], ROOT, None),
            ]
        ]
        failed = run_steps_parallel(chains, runner=runner, workers=1)
        self.assertEqual(failed, "fail")
        self.assertEqual(calls, ["ok", "fail"])

    def test_running_chain_skips_remaining_steps_after_sibling_failure(self) -> None:
        release_b = threading.Event()
        b_started = threading.Event()
        calls: list[str] = []

        def runner(argv: list[str], cwd: Path, env: dict[str, str] | None) -> int:
            label = argv[0]
            calls.append(label)
            if label == "b-first":
                b_started.set()
                release_b.wait(timeout=5)
                return 0
            if label == "a-fail":
                b_started.wait(timeout=5)
                return 1
            return 0

        threading.Timer(0.3, release_b.set).start()
        chains: list[list[tuple[str, list[str], Path, dict[str, str] | None]]] = [
            [("a-fail", ["a-fail"], ROOT, None)],
            [
                ("b-first", ["b-first"], ROOT, None),
                ("b-second", ["b-second"], ROOT, None),
            ],
        ]
        failed = run_steps_parallel(chains, runner=runner, workers=2)
        self.assertEqual(failed, "a-fail")
        self.assertIn("b-first", calls)
        self.assertNotIn("b-second", calls)

    def test_empty_steps_pass(self) -> None:
        def runner(argv: list[str], cwd: Path, env: dict[str, str] | None) -> int:
            raise AssertionError("runner must not be called for empty steps")

        self.assertIsNone(run_steps_parallel([], runner=runner))


class ExecuteStepsTest(unittest.TestCase):
    def test_prefix_steps_print_durations_and_total(self) -> None:
        calls: list[str] = []

        def runner(argv: list[str], cwd: Path, env: dict[str, str] | None) -> int:
            calls.append(argv[0])
            return 0

        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            rc = execute_steps(
                [("seq", ["seq"], ROOT, None)],
                [[("par", ["par"], ROOT, None)]],
                runner=runner,
            )
        self.assertEqual(rc, 0)
        self.assertEqual(calls, ["seq", "par"])
        output = out.getvalue()
        self.assertIn("seq (0.0s, exit 0)", output)
        self.assertIn("fastest first", output)
        self.assertIn("total", output)
        self.assertIn("all gates passed", output)

    def test_prefix_failure_skips_parallel_tail(self) -> None:
        calls: list[str] = []

        def runner(argv: list[str], cwd: Path, env: dict[str, str] | None) -> int:
            calls.append(argv[0])
            return 1

        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            rc = execute_steps(
                [("seq", ["seq"], ROOT, None)],
                [[("par", ["par"], ROOT, None)]],
                runner=runner,
            )
        self.assertEqual(rc, 1)
        self.assertEqual(calls, ["seq"])
        self.assertIn("FAILED: seq", out.getvalue())


class ManifestFieldsChangedTest(unittest.TestCase):
    def test_identical_manifests_do_not_fan_out(self) -> None:
        manifest = {"dependencies": {"a": "1"}, "scripts": {"test": "x"}}
        self.assertFalse(manifest_fields_changed(manifest, dict(manifest)))

    def test_description_only_change_does_not_fan_out(self) -> None:
        old = {"description": "one", "dependencies": {"a": "1"}}
        new = {"description": "two", "dependencies": {"a": "1"}}
        self.assertFalse(manifest_fields_changed(old, new))

    def test_dependency_change_fans_out(self) -> None:
        old = {"dependencies": {"a": "1"}}
        new = {"dependencies": {"a": "2"}}
        self.assertTrue(manifest_fields_changed(old, new))

    def test_script_change_fans_out(self) -> None:
        old = {"scripts": {"test": "x"}}
        new = {"scripts": {"test": "y"}}
        self.assertTrue(manifest_fields_changed(old, new))
