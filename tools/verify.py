#!/usr/bin/env python3
"""Verify entry point: run every formatter and linter in check mode.

Run: `python3 tools/verify.py [--fix] [--strict] [--changed]` (usually
`python tools/verify.py` on Windows). Covers every format this repo owns: web
(prettier), Python (ruff,
ty), Kotlin (ktlint), shell (shfmt, shellcheck), SQL (sqlfluff), Dockerfile
(hadolint), TOML (taplo) and PowerShell (PSScriptAnalyzer). `--fix` applies
the formatters instead of checking. `--strict` treats a missing tool as a
failure rather than a skip. `--changed` limits file checks and typechecks to
changed workspaces and omits repo-wide secret/dependency scans.

Only stdlib is used (subprocess, sys, pathlib, shutil).
"""

from __future__ import annotations

import argparse
import importlib
import shutil
import subprocess
import sys
from collections.abc import Callable
from pathlib import Path

if not __package__:
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
_scope = importlib.import_module("tools.verify_scope")
discover_changed_files: Callable[[Path, frozenset[str]], list[Path]] = (
    _scope.changed_files
)
discover_workspace_typechecks: Callable[
    [Path, list[Path], tuple[str, ...]], list[Check]
] = _scope.workspace_typechecks

_specs_mod = importlib.import_module("tools.verify_specs")
GLOBAL_SCANS = _specs_mod.GLOBAL_SCANS
_configs_mod = importlib.import_module("tools.verify_configs")
specs = _specs_mod.specs
workspace_typechecks = _specs_mod.workspace_typechecks
by_suffix = _specs_mod.by_suffix
named = _specs_mod.named
quote = _specs_mod.quote
analyzer_argv = _specs_mod.analyzer_argv
analyzer_settings = _specs_mod.analyzer_settings
multi = _specs_mod.multi
BUDGET = _specs_mod.BUDGET
TOML = _specs_mod.TOML
PYTHON = _specs_mod.PYTHON
TYPESCRIPT = _specs_mod.TYPESCRIPT
PRETTIER = _specs_mod.PRETTIER
KOTLIN = _specs_mod.KOTLIN
SHELL = _specs_mod.SHELL
SQL = _specs_mod.SQL
YAML = _specs_mod.YAML
POWERSHELL = _specs_mod.POWERSHELL
Check = _specs_mod.Check
lint_config_errors = _configs_mod.lint_config_errors
overlong = _configs_mod.overlong
_strip_jsonc = _configs_mod._strip_jsonc
MAX_FILE_LINES = _configs_mod.MAX_FILE_LINES
MAX_FILES_PER_FOLDER = _configs_mod.MAX_FILES_PER_FOLDER
overfull_folders = _configs_mod.overfull_folders
test_sleep_violations = _configs_mod.test_sleep_violations
load_return_html_baseline = _configs_mod.load_return_html_baseline
return_html_violations = _configs_mod.return_html_violations
SOURCE_SUFFIXES = _configs_mod.SOURCE_SUFFIXES
JSONC = _configs_mod.JSONC
LINT_CONFIGS = _configs_mod.LINT_CONFIGS

HELP = """Run every formatter and linter in check mode.

Usage:
  python tools/verify.py [--fix] [--strict] [--changed] [--module PATH]

Also:
  python tools/verify.py --fix       apply the formatters instead of checking
  python tools/verify.py --strict    a missing tool is a failure, not a skip
  python tools/verify.py --changed   check only changed files/workspaces;
                                     repo-wide scans are omitted
  python tools/verify.py --module    check one module (repeatable); combine
                                     with --changed to narrow it further

Tools: prettier, tsc (via npm), ruff, ty, ktlint, shfmt, shellcheck,
hadolint, yamllint, taplo, sqlfluff, psscriptanalyzer, gitleaks, osv-scanner,
npm audit. Installed by the ops-scripts installers.
""".strip()

# Generated and vendored trees. Anything with one of these path parts is
# skipped, so build/ output never gets linted as if it were source.
SKIP_DIRS = frozenset(
    {
        ".git",
        ".gradle",
        ".kotlin",
        # Stale caches from before the ty migration. mypy wrote these with
        # cwd at the repo root; without the skip, prettier would walk them.
        ".mypy_cache",
        ".ruff_cache",
        "__pycache__",
        "build",
        "coverage",
        "dist",
        "node_modules",
        "playwright-report",
        "test-results",
    }
)


def collect(root: Path) -> list[Path]:
    """Every file in the repo minus generated and vendored trees."""
    kept: list[Path] = []
    for path in root.rglob("*"):
        if not path.is_file():
            continue
        if set(path.relative_to(root).parts) & SKIP_DIRS:
            continue
        kept.append(path)
    return kept


def changed_files(root: Path) -> list[Path]:
    return discover_changed_files(root, SKIP_DIRS)


def execute(argv: list[str], root: Path) -> tuple[int, str]:
    """Run one tool and report its exit code plus trimmed output.

    argv[0] is a bare name; CreateProcess does not apply PATHEXT the way
    shutil.which does, so the .cmd/.bat shim has to be passed explicitly.
    """
    resolved = shutil.which(argv[0]) or argv[0]
    result = subprocess.run(
        [resolved, *argv[1:]],
        cwd=root,
        check=False,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    return result.returncode, ((result.stdout or "") + (result.stderr or "")).strip()


def parse_args(argv: list[str]) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description=HELP, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument(
        "--fix", action="store_true", help="apply formatters instead of checking"
    )
    parser.add_argument(
        "--strict", action="store_true", help="fail when a required tool is missing"
    )
    parser.add_argument(
        "--changed", action="store_true", help="check only changed files and workspaces"
    )
    parser.add_argument(
        "--module",
        action="append",
        default=[],
        metavar="PATH",
        help="limit checks to a module (repeatable)",
    )
    return parser.parse_args(argv)


def module_paths(
    parser: argparse.ArgumentParser, values: list[str], root: Path
) -> list[Path]:
    modules: list[Path] = []
    for raw in values:
        path = (root / raw).resolve()
        if not path.is_relative_to(root) or not path.is_dir():
            parser.error(f"module must be a directory inside the repository: {raw}")
        modules.append(path)
    return modules


def selected_sources(root: Path, changed: bool, modules: list[Path]) -> list[Path]:
    sources = (
        sorted({path for module in modules for path in collect(module)})
        if modules
        else collect(root)
    )
    if changed:
        modified = set(changed_files(root))
        sources = [path for path in sources if path in modified]
    return sources


def check_max_lines(sources: list[Path]) -> str | None:
    long = overlong(sources)
    if long:
        print(f"FAIL max-lines (over {MAX_FILE_LINES} lines)")
        for path, lines in long:
            print(f"  {lines:5d}  {path}")
        return "max-lines"
    print(f"PASS max-lines (nothing over {MAX_FILE_LINES} lines)")
    return None


def check_max_files(root: Path, sources: list[Path]) -> str | None:
    full = overfull_folders(root, sources)
    if full:
        print(f"FAIL max-files-per-folder (over {MAX_FILES_PER_FOLDER} files)")
        for path, count in full:
            print(f"  {count:5d}  {path}")
        return "max-files-per-folder"
    print(f"PASS max-files-per-folder (nothing over {MAX_FILES_PER_FOLDER} files)")
    return None


def check_test_sleep(root: Path, sources: list[Path]) -> str | None:
    sleeps = test_sleep_violations(root, sources)
    if sleeps:
        print("FAIL no-test-sleep (sleep calls in test files)")
        for path, count in sleeps:
            print(f"  {count:5d}  {path}")
        print("  Wait on events, latches, or conditions instead of sleeping.")
        return "no-test-sleep"
    print("PASS no-test-sleep (no sleep calls in test files)")
    return None


def check_return_html(root: Path, sources: list[Path]) -> str | None:
    try:
        baseline = load_return_html_baseline(root)
    except (TypeError, ValueError) as error:
        print(f"FAIL return-html-baseline ({error})")
        return "return-html-baseline"
    mismatched = return_html_violations(root, sources, baseline)
    if mismatched:
        print("FAIL return-html-baseline (return html differs from baseline)")
        for path, count, allowed in mismatched:
            if count > allowed:
                print(f"  {count:5d} > {allowed:5d}  {path}")
            else:
                print(f"  baseline {allowed:5d} > actual {count:5d}  {path}")
        print("  Convert returns to named locals and shrink the baseline.")
        return "return-html-baseline"
    print("PASS return-html-baseline (no file over its baseline)")
    return None


def check_oxlint_config(root: Path, sources: list[Path]) -> str | None:
    broken = lint_config_errors(root, sources)
    if broken:
        print("FAIL oxlint-config")
        for path, message in broken:
            print(f"  {path}: {message}")
        return "oxlint-config"
    print("PASS oxlint-config")
    return None


def run_checks(
    root: Path, sources: list[Path], fix: bool, strict: bool, scoped: bool
) -> int:
    missing: list[str] = []
    failed: list[str] = []
    for label in (
        check_max_lines(sources),
        check_max_files(root, sources),
        check_test_sleep(root, sources),
        check_return_html(root, sources),
        check_oxlint_config(root, sources),
    ):
        if label is not None:
            failed.append(label)
    for label, tool, command in specs(root, sources, fix, scoped):
        if shutil.which(tool) is None:
            print(f"SKIP {label} ({tool} not on PATH)")
            missing.append(label)
            continue
        code, output = execute(command, root)
        if code == 0:
            print(f"PASS {label}")
            continue
        print(f"FAIL {label}")
        failed.append(label)
        if output:
            print(output)
    omitted = len(GLOBAL_SCANS) if scoped else 0
    if scoped:
        for label, _tool, _command in GLOBAL_SCANS:
            print(f"OMIT {label} (repo-wide scan; run without --changed/--module)")
    summary = (
        f"{len(failed)} failed, {len(missing)} skipped, "
        f"{omitted} repo-wide scans omitted"
    )
    print(f"\n{summary}")
    if missing:
        print("skipped (install via ops-scripts): " + ", ".join(missing))
    if failed:
        return 1
    return 1 if (strict and missing) else 0


def main(argv: list[str]) -> int:
    """Run the selected checks and summarise pass, fail, skip, and omissions."""
    _scope.safe_console()
    args = parse_args(argv)
    root = Path(__file__).resolve().parent.parent
    parser = argparse.ArgumentParser()
    modules = module_paths(parser, args.module, root)
    scoped = args.changed or bool(modules)
    sources = selected_sources(root, args.changed, modules)
    scope = "scoped" if scoped else "repository"
    print(f"Scope: {len(sources)} files ({scope})")
    return run_checks(root, sources, args.fix, args.strict, scoped)


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
