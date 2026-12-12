"""Config-file validation helpers: JSONC stripping, oxlint config checks,
the no-test-sleep freeze check, and the return-html baseline ratchet."""

from __future__ import annotations

import json
import re
from pathlib import Path

JSONC = (".oxlintrc.json", ".oxlintrc.jsonc")
LINT_CONFIGS = (".oxlintrc.json",)
MAX_FILE_LINES = 500
SOURCE_SUFFIXES = frozenset(
    {".kt", ".kts", ".ts", ".tsx", ".js", ".mjs", ".cjs", ".py", ".pyi", ".sh", ".bash"}
)


def overlong(files: list[Path], limit: int = MAX_FILE_LINES) -> list[tuple[str, int]]:
    """Source files over the shared length budget, longest first.

    Counts non-blank lines so the number matches oxlint `max-lines` with
    `skipBlankLines: true`; two checkers must not report different counts.
    """
    tall = [
        (
            str(path),
            sum(
                1
                for line in path.open(encoding="utf-8", errors="replace")
                if line.strip()
            ),
        )
        for path in files
        if path.suffix.lower() in SOURCE_SUFFIXES
    ]
    return sorted((x for x in tall if x[1] > limit), key=lambda x: -x[1])


RETURN_HTML_BASELINE = Path("tools/return_html_baseline.json")
RETURN_HTML_PATTERN = re.compile(r"return\s+html\b")
RETURN_HTML_SUFFIXES = frozenset({".ts", ".tsx"})


def load_return_html_baseline(root: Path) -> dict[str, int]:
    """Per-file `return html` allowances; a missing baseline allows none.

    Raises ValueError/TypeError on a malformed baseline (not a JSON
    object of non-negative integer counts) so callers can fail cleanly.
    """
    path = root / RETURN_HTML_BASELINE
    if not path.is_file():
        return {}
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as error:
        raise ValueError(f"cannot read return-html baseline {path}: {error}") from error
    if not isinstance(data, dict):
        raise TypeError(f"return-html baseline {path} must be a JSON object")
    baseline: dict[str, int] = {}
    for key, value in data.items():
        if not isinstance(value, int) or isinstance(value, bool):
            raise TypeError(
                f"return-html baseline {path}: count for {key!r} must be an integer"
            )
        if value < 0:
            raise ValueError(
                f"return-html baseline {path}: count for {key!r} must be non-negative"
            )
        baseline[str(key)] = value
    return baseline


def return_html_violations(
    root: Path, files: list[Path], baseline: dict[str, int]
) -> list[tuple[str, int, int]]:
    """Files whose `return html` count differs from their baseline.

    The rule in AGENTS.md (build the result in a named local, then return
    the variable) is ratcheted, not banned outright: existing counts are
    baselined in tools/return_html_baseline.json and may only shrink.
    Both directions fail: count above allowance is new debt, allowance
    above count is a stale baseline that must shrink in the same change
    (otherwise raising an allowance would pass silently). Counts are
    pattern matches, comments included, so the checker and the baseline
    always agree. Returns (relative path, count, allowance).
    """
    resolved_root = root.resolve()
    violations: list[tuple[str, int, int]] = []
    for path in files:
        if path.suffix.lower() not in RETURN_HTML_SUFFIXES:
            continue
        try:
            relative = path.resolve().relative_to(resolved_root).as_posix()
        except ValueError:
            continue
        text = path.read_text(encoding="utf-8", errors="replace")
        count = len(RETURN_HTML_PATTERN.findall(text))
        allowed = baseline.get(relative, 0)
        if count != allowed:
            violations.append((relative, count, allowed))
    # Baseline entries for files that no longer exist are dead weight:
    # flag them in any run (existence is scope-independent), unlike the
    # per-file counts above which only the scanned files can judge.
    scanned = {
        path.resolve().relative_to(resolved_root).as_posix()
        for path in files
        if path.suffix.lower() in RETURN_HTML_SUFFIXES
        and path.resolve().is_relative_to(resolved_root)
    }
    for relative, allowed in baseline.items():
        if relative not in scanned and not (root / relative).is_file():
            violations.append((relative, 0, allowed))
    return sorted(violations)


_TS_SLEEP = re.compile(r"waitForTimeout\s*\(|await\s+sleep\s*\(")
TEST_SLEEP_PATTERNS: dict[str, re.Pattern[str]] = {
    ".kt": re.compile(r"Thread\.sleep\s*\("),
    ".java": re.compile(r"Thread\.sleep\s*\("),
    ".ts": _TS_SLEEP,
    ".tsx": _TS_SLEEP,
    ".js": _TS_SLEEP,
    ".mjs": _TS_SLEEP,
    ".cjs": _TS_SLEEP,
    ".py": re.compile(r"time\.sleep\s*\("),
}


def _is_test_path(relative: str) -> bool:
    lowered = relative.lower()
    parts = lowered.split("/")
    name = parts[-1]
    return (
        any(part in ("test", "tests", "e2e") for part in parts)
        or ".test." in name
        or ".spec." in name
        or name.endswith(("test.kt", "tests.kt", "_test.py"))
        or name.startswith("test_")
    )


def test_sleep_violations(root: Path, files: list[Path]) -> list[tuple[str, int]]:
    """Sleep calls in test files: frozen at zero (issue #552 follow-up).

    Sleeps make suites slow and flaky; tests must wait on events, latches,
    or conditions instead. Main-source sleeps are not judged here. Returns
    (relative path, count) sorted by path.
    """
    resolved_root = root.resolve()
    violations: list[tuple[str, int]] = []
    for path in files:
        pattern = TEST_SLEEP_PATTERNS.get(path.suffix.lower())
        if pattern is None:
            continue
        try:
            relative = path.resolve().relative_to(resolved_root).as_posix()
        except ValueError:
            continue
        if not _is_test_path(relative):
            continue
        text = path.read_text(encoding="utf-8", errors="replace")
        count = len(pattern.findall(text))
        if count:
            violations.append((relative, count))
    return sorted(violations)


MAX_FILES_PER_FOLDER = 10
FOLDER_SUFFIXES = frozenset({".ts", ".tsx", ".js", ".mjs", ".cjs"})
FOLDER_SEGMENTS = frozenset({"src", "test", "scripts", "e2e"})
FOLDER_EXCLUDED_SEGMENTS = frozenset(
    {
        "node_modules",
        "dist",
        "dist-server",
        "build",
        "generated",
        "coverage",
        ".git",
        ".gradle",
        ".kotlin",
        "__pycache__",
    }
)


def overfull_folders(
    root: Path, files: list[Path], limit: int = MAX_FILES_PER_FOLDER
) -> list[tuple[str, int]]:
    """Folders holding more than `limit` direct counted source files, fullest first.

    Only folders touched by `files` are judged, but the count is every counted
    file on disk in the folder, so a scoped run still fails when a change adds
    the (limit + 1)-th file to a folder. Counted folders are those under
    `apps/` with a `src`, `test`, `scripts`, or `e2e` directory segment;
    generated and build trees are excluded. Only direct children count.
    """
    folders: set[Path] = set()
    for path in files:
        if path.suffix.lower() not in FOLDER_SUFFIXES:
            continue
        try:
            parts = path.relative_to(root).parts
        except ValueError:
            continue
        if not parts or parts[0] != "apps":
            continue
        if FOLDER_EXCLUDED_SEGMENTS & set(parts):
            continue
        if not FOLDER_SEGMENTS & set(parts[:-1]):
            continue
        folders.add(path.parent)
    over: list[tuple[str, int]] = []
    for folder in folders:
        if not folder.is_dir():
            continue
        count = sum(
            1
            for child in folder.iterdir()
            if child.is_file() and child.suffix.lower() in FOLDER_SUFFIXES
        )
        if count > limit:
            over.append((str(folder), count))
    return sorted(over, key=lambda item: (-item[1], item[0]))


def _strip_jsonc(text: str) -> str:
    """Blank out JSONC comments, keeping every line and column where it was.

    Both comment forms are handled: `/* ... */` blocks, which may span lines, and
    `//` to end of line. A later parse error therefore still points at the line
    and column the author sees in their editor, which is why comment characters
    are replaced by equal-length whitespace rather than removed, and why that
    whitespace keeps any newlines inside it.

    This scans the text rather than running two regexes, because a regex cannot
    tell a comment marker from the same characters inside a JSON string, and
    here that is not hypothetical. The root .oxlintrc.json carries the glob
    "**/node_modules/**", and a naive block-comment regex reads its trailing `*/`
    as closing a block that the leading `**/` never opened, blanking the whole
    ignorePatterns list and turning a valid config into a parse error. Tracking
    whether the scan is inside a string is what keeps that file readable, and it
    also removes the earlier caveat about `//` inside strings for free.

    Backslash escapes are honoured while inside a string, so a string holding an
    escaped quote does not end early and turn the rest of the line into a
    comment. Stated in prose rather than with a literal example on purpose: a
    backslash inside a docstring needs doubling, and getting that count wrong
    silently changes what the example claims.
    """
    out: list[str] = []
    index = 0
    length = len(text)
    in_string = False
    escaped = False

    while index < length:
        char = text[index]
        nxt = text[index + 1] if index + 1 < length else ""

        if in_string:
            out.append(char)
            if escaped:
                escaped = False
            elif char == "\\":
                escaped = True
            elif char == '"':
                in_string = False
            index += 1
            continue

        if char == '"':
            in_string = True
            out.append(char)
            index += 1
            continue

        if char == "/" and nxt == "/":
            while index < length and text[index] != "\n":
                out.append(" ")
                index += 1
            continue

        if char == "/" and nxt == "*":
            while index < length:
                if text[index] == "*" and index + 1 < length and text[index + 1] == "/":
                    out.append("  ")
                    index += 2
                    break
                out.append("\n" if text[index] == "\n" else " ")
                index += 1
            continue

        out.append(char)
        index += 1

    return "".join(out)


def lint_config_errors(root: Path, files: list[Path]) -> list[tuple[str, str]]:
    """Parse every oxlint config and report the ones that are not valid.

    Nothing else validated these. Prettier does not format .oxlintrc.json, and
    oxlint only reads a config when some app happens to run its own lint, so a
    malformed one passed every other gate here and then failed confusingly much
    later, inside an unrelated app's lint run. That happened for real: a trailing
    comma in apps/baseball/.oxlintrc.json survived `verify.py --strict`
    reporting 0 failed.

    These files are JSONC, not JSON. The repo's own carry `//` comments saying
    why a rule is off, which json.loads rejects outright, so comments are removed
    before parsing rather than reaching for a permissive parser.

    Comments are replaced with equivalent blank space rather than deleted, so a
    parse error still reports the line and column the author sees in their editor.
    See _strip_jsonc, which does the stripping; it tracks string context, so a
    config may hold a URL or a glob containing "//" or "*/" without either being
    read as a comment.
    """
    errors: list[tuple[str, str]] = []
    for path in files:
        if path.name not in LINT_CONFIGS:
            continue
        try:
            text = path.read_text(encoding="utf-8")
        except OSError as exc:  # unreadable is a failure, not a skip
            errors.append((str(path.relative_to(root)), str(exc)))
            continue
        stripped = _strip_jsonc(text)
        try:
            json.loads(stripped)
        except json.JSONDecodeError as exc:
            errors.append(
                (
                    str(path.relative_to(root)),
                    f"line {exc.lineno} column {exc.colno}: {exc.msg}",
                )
            )
    return errors
