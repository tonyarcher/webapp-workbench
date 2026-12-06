"""Check-spec assembly for tools/verify.py: which tool runs on which files."""

from __future__ import annotations

import importlib
import sys
from pathlib import Path

if not __package__:
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
_scope = importlib.import_module("tools.verify_scope")
discover_workspace_typechecks = _scope.workspace_typechecks

GLOBAL_SCANS = (
    ("gitleaks", "gitleaks", ["gitleaks", "detect", "--no-banner", "--redact"]),
    ("osv-scanner", "osv-scanner", ["osv-scanner", "-r", "."]),
    ("npm-audit", "npm", ["npm", "audit", "--omit=dev", "--audit-level=high"]),
)


# Rough ceiling on one command line. A .bat/.cmd shim routes through cmd.exe,
# which caps near 8k characters, so paths are packed by length not by count.
BUDGET = 5000

TOML = (".toml",)
PYTHON = (".py", ".pyi")
TYPESCRIPT = (".ts", ".tsx", ".js", ".mjs", ".cjs")
PRETTIER = (
    ".ts",
    ".tsx",
    ".js",
    ".mjs",
    ".cjs",
    ".json",
    ".jsonc",
    ".css",
    ".scss",
    ".less",
    ".html",
    ".md",
    ".mdx",
    ".yaml",
    ".yml",
)
KOTLIN = (".kt", ".kts")
SHELL = (".sh", ".bash")
SQL = (".sql",)
YAML = (".yml", ".yaml")
POWERSHELL = (".ps1", ".psm1")
# Config files that allow // comments, so they are JSONC rather than JSON and
# json.loads rejects them. Named explicitly because the extension is .json.
JSONC = (".oxlintrc.json", ".oxlintrc.jsonc")
SOURCE_SUFFIXES = frozenset(
    {".kt", ".kts", ".ts", ".tsx", ".js", ".mjs", ".cjs", ".py", ".pyi", ".sh", ".bash"}
)

Check = tuple[str, str, list[str]]


def workspace_typechecks(root: Path, files: list[Path]) -> list[Check]:
    return discover_workspace_typechecks(root, files, TYPESCRIPT)


def by_suffix(files: list[Path], suffixes: tuple[str, ...]) -> list[str]:
    """Absolute paths of the files carrying one of the given suffixes."""
    return [str(path) for path in files if path.suffix.lower() in suffixes]


def named(files: list[Path], names: tuple[str, ...]) -> list[str]:
    """Absolute paths of the files whose base name is one of the given names."""
    return [str(path) for path in files if path.name in names]


def quote(path: str) -> str:
    """Single-quote a path for an inline PowerShell string literal."""
    return "'" + path.replace("'", "''") + "'"


def analyzer_argv(paths: list[str], settings: str | None) -> list[str]:
    """One pwsh invocation that analyses every PowerShell file at once."""
    listed = ", ".join(quote(path) for path in paths)
    extra = " -Settings " + quote(settings) if settings else ""
    call = " | ForEach-Object { Invoke-ScriptAnalyzer -Path $_" + extra + " }); "
    scan = "$r = @(" + listed + call
    report = (
        "$r | Format-Table RuleName,Severity,ScriptName,Line -AutoSize | Out-String "
    )
    script = scan + report + "| Write-Host; if ($r.Count -gt 0) { exit 1 }; exit 0"
    return ["pwsh", "-NoProfile", "-Command", script]


def analyzer_settings(root: Path) -> str | None:
    """The repo's PSScriptAnalyzer settings file, when it has one."""
    for candidate in (
        root / "PSScriptAnalyzerSettings.psd1",
        root / "windows" / "PSScriptAnalyzerSettings.psd1",
    ):
        if candidate.exists():
            return str(candidate)
    return None


def multi(label: str, tool: str, head: list[str], paths: list[str]) -> list[Check]:
    """One check per batch of paths, so no single command line overflows."""
    if not paths:
        return []
    fixed = sum(len(part) for part in head)
    groups: list[list[str]] = []
    current: list[str] = []
    used = fixed
    for path in paths:
        if current and used + len(path) > BUDGET:
            groups.append(current)
            current = []
            used = fixed
        current.append(path)
        used += len(path) + 1
    if current:
        groups.append(current)
    total = len(groups)
    return [
        (label if total == 1 else f"{label}[{index}]", tool, [*head, *group])
        for index, group in enumerate(groups, start=1)
    ]


def specs(
    root: Path, files: list[Path], fix: bool, scoped: bool = False
) -> list[Check]:
    """Label, executable and argv for each check, in run order."""
    config = str(root / ".sqlfluff")
    flag = ["-F"] if fix else []
    edit = ["-w"] if fix else ["-d"]
    biome_paths = by_suffix(files, PRETTIER)
    biome_head = ["biome", "format", "--no-errors-on-unmatched"]
    biome_head += ["--write"] if fix else []
    biome_dot = biome_head + ["."]
    biome_lint_head = [
        "biome",
        "lint",
        "--error-on-warnings",
        "--no-errors-on-unmatched",
    ]
    prettier = (
        multi("biome", "biome", biome_head, biome_paths)
        if scoped
        else [("biome", "biome", biome_dot)]
    )
    typechecks = (
        workspace_typechecks(root, files)
        if scoped
        else [("tsc", "npm", ["npm", "run", "typecheck"])]
    )
    biome_lint = (
        multi("biome-lint", "biome", biome_lint_head, biome_paths)
        if scoped
        else [("biome-lint", "biome", ["biome", "lint", "."])]
    )
    entries: list[Check] = [*prettier, *biome_lint, *typechecks]
    ruff_paths = by_suffix(files, PYTHON)
    if not scoped or ruff_paths:
        ruff_tail = ruff_paths if scoped else ["."]
        entries += [
            (
                "ruff-check",
                "ruff",
                ["ruff", "check", *(["--fix"] if fix else []), *ruff_tail],
            ),
            (
                "ruff-format",
                "ruff",
                ["ruff", "format", *([] if fix else ["--check"]), *ruff_tail],
            ),
        ]
    entries += multi("ty", "ty", ["ty", "check"], by_suffix(files, PYTHON))
    entries += multi("ktlint", "ktlint", ["ktlint", *flag], by_suffix(files, KOTLIN))
    entries += multi("shfmt", "shfmt", ["shfmt", *edit], by_suffix(files, SHELL))
    entries += multi(
        "shellcheck", "shellcheck", ["shellcheck"], by_suffix(files, SHELL)
    )
    entries += multi(
        "hadolint", "hadolint", ["hadolint"], named(files, ("Dockerfile",))
    )
    entries += multi("yamllint", "yamllint", ["yamllint"], by_suffix(files, YAML))
    if fix:
        entries += multi("taplo", "taplo", ["taplo", "fmt"], by_suffix(files, TOML))
        head = ["sqlfluff", "fix", "--config", config]
        entries += multi("sqlfluff", "sqlfluff", head, by_suffix(files, SQL))
    else:
        entries += multi(
            "taplo", "taplo", ["taplo", "fmt", "--check"], by_suffix(files, TOML)
        )
        head = ["sqlfluff", "lint", "--config", config]
        entries += multi("sqlfluff", "sqlfluff", head, by_suffix(files, SQL))
    # Check-only tools run in both modes: --fix applies formatters but still
    # reports what it cannot fix, instead of exiting 0 unchecked.
    powershell = by_suffix(files, POWERSHELL)
    if powershell:
        entries.append(
            (
                "psscriptanalyzer",
                "pwsh",
                analyzer_argv(powershell, analyzer_settings(root)),
            )
        )
    # Repo-wide scans, not per-file: secrets in the working tree and history, and
    # known CVEs in every dependency tree. Check-only, in both modes. They run
    # last because they are the slowest and the least likely to need a rerun
    # after a formatting fix.
    if not scoped:
        entries += list(GLOBAL_SCANS)
    return entries
