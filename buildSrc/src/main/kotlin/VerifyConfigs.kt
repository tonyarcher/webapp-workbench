package workbench

/*
 * Config-file validation helpers for the `verify` task: the shared length
 * budget, the return-html baseline ratchet, the no-test-sleep freeze check,
 * the max-files-per-folder rule, and oxlint config parsing. Ported from
 * tools/verify_configs.py with identical semantics.
 */

const val MAX_FILE_LINES = 500
const val MAX_FILES_PER_FOLDER = 10

val SOURCE_SUFFIXES: Set<String> =
    setOf(".kt", ".kts", ".ts", ".tsx", ".js", ".mjs", ".cjs", ".py", ".pyi", ".sh", ".bash")
val LINT_CONFIGS: Set<String> = setOf(".oxlintrc.json")

/** Source files over the shared length budget, longest first. Counts non-blank lines. */
internal fun overlong(files: List<java.io.File>, limit: Int = MAX_FILE_LINES): List<Pair<String, Int>> {
    val tall = files
        .filter { suffixOf(it) in SOURCE_SUFFIXES }
        .map { path ->
            val count = path.bufferedReader().useLines { lines -> lines.count { it.isNotBlank() } }
            path.absolutePath to count
        }
    return tall.filter { it.second > limit }.sortedByDescending { it.second }
}

private val RETURN_HTML_BASELINE_RELATIVE = java.io.File("tools", "return_html_baseline.json").path
private val RETURN_HTML_PATTERN: Regex = Regex("return\\s+html\\b")
private val RETURN_HTML_SUFFIXES: Set<String> = setOf(".ts", ".tsx")

/**
 * Per-file `return html` allowances; a missing baseline allows none.
 * Throws IllegalArgumentException on a malformed baseline so callers fail cleanly.
 */
internal fun loadReturnHtmlBaseline(root: java.io.File): Map<String, Int> {
    val path = java.io.File(root, RETURN_HTML_BASELINE_RELATIVE)
    if (!path.isFile) return emptyMap()
    val text = path.readText()
    // Strict first: JsonSlurper accepts trailing commas/comments that
    // json.loads rejects, and the Python check failed cleanly on those.
    val strictError = strictJsonError(text)
    if (strictError != null) {
        throw IllegalArgumentException("cannot read return-html baseline $path: $strictError")
    }
    val data = try {
        groovy.json.JsonSlurper().parseText(text)
    } catch (error: Exception) {
        throw IllegalArgumentException("cannot read return-html baseline $path: ${error.message}")
    }
    if (data !is Map<*, *>) {
        throw IllegalArgumentException("return-html baseline $path must be a JSON object")
    }
    val baseline = LinkedHashMap<String, Int>()
    for ((key, value) in data) {
        if (value !is Int && value !is Long) {
            throw IllegalArgumentException("return-html baseline $path: count for '$key' must be an integer")
        }
        val count = value.toInt()
        if (count < 0) {
            throw IllegalArgumentException("return-html baseline $path: count for '$key' must be non-negative")
        }
        baseline[key.toString()] = count
    }
    return baseline
}

private fun relativePosix(root: java.io.File, path: java.io.File): String? {
    val resolvedRoot = canonicalOrNormalized(root)
    val resolved = canonicalOrNormalized(path)
    if (!resolved.toPath().startsWith(resolvedRoot.toPath())) return null
    return resolved.relativeTo(resolvedRoot).invariantSeparatorsPath
}

/**
 * Files whose `return html` count differs from their baseline, in both
 * directions: above the allowance is new debt, allowance above count is a
 * stale baseline that must shrink in the same change.
 */
internal fun returnHtmlViolations(
    root: java.io.File,
    files: List<java.io.File>,
    baseline: Map<String, Int>,
): List<Triple<String, Int, Int>> {
    val violations = mutableListOf<Triple<String, Int, Int>>()
    for (path in files) {
        if (suffixOf(path) !in RETURN_HTML_SUFFIXES) continue
        val relative = relativePosix(root, path) ?: continue
        val count = RETURN_HTML_PATTERN.findAll(path.readText()).count()
        val allowed = baseline[relative] ?: 0
        if (count != allowed) violations.add(Triple(relative, count, allowed))
    }
    val scanned = files
        .filter { suffixOf(it) in RETURN_HTML_SUFFIXES }
        .mapNotNull { relativePosix(root, it) }
        .toSet()
    for ((relative, allowed) in baseline) {
        if (relative !in scanned && !java.io.File(root, relative).isFile) {
            violations.add(Triple(relative, 0, allowed))
        }
    }
    return violations.sortedBy { it.first }
}

private val KOTLIN_SYSTEM_OUT_BASELINE_RELATIVE =
    java.io.File("tools", "kotlin_system_out_baseline.json").path
private val KOTLIN_SYSTEM_OUT_PATTERN: Regex =
    Regex(
        "\\bSystem\\.(?:out|err)\\b" +
            "|(?<!\\bSystem\\.(?:out|err)\\.)\\bprintln\\s*\\(" +
            "|(?<!\\bSystem\\.(?:out|err)\\.)\\bprint\\s*\\(",
    )

/**
 * Per-file System.out/err allowances for Kotlin main sources; a missing
 * baseline allows none. Throws IllegalArgumentException on a malformed baseline.
 */
internal fun loadKotlinSystemOutBaseline(root: java.io.File): Map<String, Int> {
    val path = java.io.File(root, KOTLIN_SYSTEM_OUT_BASELINE_RELATIVE)
    if (!path.isFile) return emptyMap()
    val text = path.readText()
    val strictError = strictJsonError(text)
    if (strictError != null) {
        throw IllegalArgumentException("cannot read kotlin-system-out baseline $path: $strictError")
    }
    val data = try {
        groovy.json.JsonSlurper().parseText(text)
    } catch (error: Exception) {
        throw IllegalArgumentException("cannot read kotlin-system-out baseline $path: ${error.message}")
    }
    if (data !is Map<*, *>) {
        throw IllegalArgumentException("kotlin-system-out baseline $path must be a JSON object")
    }
    val baseline = LinkedHashMap<String, Int>()
    for ((key, value) in data) {
        if (value !is Int && value !is Long) {
            throw IllegalArgumentException("kotlin-system-out baseline $path: count for '$key' must be an integer")
        }
        val count = value.toInt()
        if (count < 0) {
            throw IllegalArgumentException("kotlin-system-out baseline $path: count for '$key' must be non-negative")
        }
        baseline[key.toString()] = count
    }
    return baseline
}

private fun isKotlinMainSource(relative: String): Boolean {
    val normalized = relative.replace('\\', '/')
    if (!normalized.startsWith("apps/")) return false
    if (!normalized.endsWith(".kt")) return false
    if ("/src/main/" !in normalized) return false
    // The structured log sink is the only place allowed to write to stdout/stderr.
    if (normalized.endsWith("/log/JsonLog.kt")) return false
    return true
}

/**
 * Kotlin main-source files whose System.out/err count differs from their
 * baseline. Above the allowance is new debt; allowance above count is a stale
 * baseline that must shrink in the same change.
 */
internal fun kotlinSystemOutViolations(
    root: java.io.File,
    files: List<java.io.File>,
    baseline: Map<String, Int>,
): List<Triple<String, Int, Int>> {
    val violations = mutableListOf<Triple<String, Int, Int>>()
    for (path in files) {
        if (suffixOf(path) != ".kt") continue
        val relative = relativePosix(root, path) ?: continue
        if (!isKotlinMainSource(relative)) continue
        val count = KOTLIN_SYSTEM_OUT_PATTERN.findAll(path.readText()).count()
        val allowed = baseline[relative] ?: 0
        if (count != allowed) violations.add(Triple(relative, count, allowed))
    }
    val scanned = files
        .filter { suffixOf(it) == ".kt" }
        .mapNotNull { relativePosix(root, it) }
        .filter { isKotlinMainSource(it) }
        .toSet()
    for ((relative, allowed) in baseline) {
        if (relative !in scanned && !java.io.File(root, relative).isFile) {
            violations.add(Triple(relative, 0, allowed))
        }
    }
    return violations.sortedBy { it.first }
}
private val TS_SLEEP: Regex = Regex("waitForTimeout\\s*\\(|await\\s+sleep\\s*\\(")
private val TEST_SLEEP_PATTERNS: Map<String, Regex> = mapOf(
    ".kt" to Regex("Thread\\.sleep\\s*\\("),
    ".java" to Regex("Thread\\.sleep\\s*\\("),
    ".ts" to TS_SLEEP,
    ".tsx" to TS_SLEEP,
    ".js" to TS_SLEEP,
    ".mjs" to TS_SLEEP,
    ".cjs" to TS_SLEEP,
    ".py" to Regex("time\\.sleep\\s*\\("),
)

internal fun isTestPath(relative: String): Boolean {
    val lowered = relative.lowercase()
    val parts = lowered.split("/")
    val name = parts.last()
    return parts.any { it in setOf("test", "tests", "e2e") } ||
        ".test." in name ||
        ".spec." in name ||
        name.endsWith("test.kt") ||
        name.endsWith("tests.kt") ||
        name.endsWith("_test.py") ||
        name.startsWith("test_")
}

/** Sleep calls in test files: frozen at zero. Returns (relative path, count) sorted by path. */
internal fun testSleepViolations(root: java.io.File, files: List<java.io.File>): List<Pair<String, Int>> {
    val violations = mutableListOf<Pair<String, Int>>()
    for (path in files) {
        val pattern = TEST_SLEEP_PATTERNS[suffixOf(path)] ?: continue
        val relative = relativePosix(root, path) ?: continue
        if (!isTestPath(relative)) continue
        val count = pattern.findAll(path.readText()).count()
        if (count > 0) violations.add(relative to count)
    }
    return violations.sortedBy { it.first }
}

private val FOLDER_SUFFIXES: Set<String> = setOf(".ts", ".tsx", ".js", ".mjs", ".cjs")
private val FOLDER_SEGMENTS: Set<String> = setOf("src", "test", "scripts", "e2e")
private val FOLDER_EXCLUDED_SEGMENTS: Set<String> = setOf(
    "node_modules", "dist", "dist-server", "build", "generated", "coverage",
    ".git", ".gradle", ".kotlin", "__pycache__",
)

/**
 * Folders holding more than `limit` direct counted source files, fullest first.
 * Only folders touched by `files` are judged, but the count is every counted
 * file on disk in the folder.
 */
internal fun overfullFolders(
    root: java.io.File,
    files: List<java.io.File>,
    limit: Int = MAX_FILES_PER_FOLDER,
): List<Pair<String, Int>> {
    val folders = mutableSetOf<java.io.File>()
    for (path in files) {
        if (suffixOf(path) !in FOLDER_SUFFIXES) continue
        val relative = try {
            path.relativeTo(root)
        } catch (_: IllegalArgumentException) {
            continue
        }
        val parts = relative.path.split(java.io.File.separatorChar)
        if (parts.firstOrNull() != "apps") continue
        if (parts.any { it in FOLDER_EXCLUDED_SEGMENTS }) continue
        if (parts.dropLast(1).none { it in FOLDER_SEGMENTS }) continue
        folders.add(path.parentFile)
    }
    val over = mutableListOf<Pair<String, Int>>()
    for (folder in folders) {
        if (!folder.isDirectory) continue
        val count = folder.listFiles()?.count {
            it.isFile && suffixOf(it) in FOLDER_SUFFIXES
        } ?: 0
        if (count > limit) over.add(folder.absolutePath to count)
    }
    return over.sortedWith(compareByDescending<Pair<String, Int>> { it.second }.thenBy { it.first })
}

/**
 * Blank out JSONC comments, keeping every line and column where it was.
 * Tracks string context (with backslash escapes) so comment markers inside
 * strings (a URL, or a glob ending in star-slash) survive untouched.
 */
internal fun stripJsonc(text: String): String {
    val out = StringBuilder(text.length)
    var index = 0
    var inString = false
    var escaped = false
    while (index < text.length) {
        val char = text[index]
        val next = if (index + 1 < text.length) text[index + 1] else '\u0000'
        if (inString) {
            out.append(char)
            if (escaped) {
                escaped = false
            } else if (char == '\\') {
                escaped = true
            } else if (char == '"') {
                inString = false
            }
            index++
            continue
        }
        if (char == '"') {
            inString = true
            out.append(char)
            index++
            continue
        }
        if (char == '/' && next == '/') {
            while (index < text.length && text[index] != '\n') {
                out.append(' ')
                index++
            }
            continue
        }
        if (char == '/' && next == '*') {
            index += 2
            out.append("  ")
            while (index < text.length) {
                if (text[index] == '*' && index + 1 < text.length && text[index + 1] == '/') {
                    out.append("  ")
                    index += 2
                    break
                }
                out.append(if (text[index] == '\n') '\n' else ' ')
                index++
            }
            continue
        }
        out.append(char)
        index++
    }
    return out.toString()
}

/**
 * Strict JSON validation with Python-style positions ("line L column C: ...").
 * Groovy's JsonSlurper accepts trailing commas, which json.loads rejects, so
 * the oxlint-config check cannot rely on it. Grammar: value = object, array,
 * string, number, true, false, null; nothing may follow the top-level value.
 */
private class StrictJsonParser(private val text: String) {
    private var index = 0

    private fun position(): Pair<Int, Int> {
        var line = 1
        var column = 1
        for (i in 0 until index) {
            if (text[i] == '\n') {
                line++
                column = 1
            } else {
                column++
            }
        }
        return line to column
    }

    private fun fail(message: String): IllegalArgumentException {
        val (line, column) = position()
        return IllegalArgumentException("line $line column $column: $message")
    }

    private fun skipWhitespace() {
        while (index < text.length && text[index] in " \t\r\n") index++
    }

    private fun peek(): Char = if (index < text.length) text[index] else '\u0000'

    fun parse(): String? = try {
        skipWhitespace()
        parseValue()
        skipWhitespace()
        if (index != text.length) throw fail("Extra data")
        null
    } catch (error: IllegalArgumentException) {
        error.message
    }

    private fun parseValue() {
        when (peek()) {
            '{' -> parseObject()
            '[' -> parseArray()
            '"' -> parseString()
            't' -> parseLiteral("true")
            'f' -> parseLiteral("false")
            'n' -> parseLiteral("null")
            else -> parseNumber()
        }
    }

    private fun parseLiteral(word: String) {
        if (!text.regionMatches(index, word, 0, word.length)) throw fail("Expecting value")
        index += word.length
    }

    private fun expect(char: Char, message: String) {
        if (peek() != char) throw fail(message)
        index++
    }

    private fun parseObject() {
        expect('{', "Expecting '{'")
        skipWhitespace()
        if (peek() == '}') {
            index++
            return
        }
        while (true) {
            skipWhitespace()
            if (peek() != '"') throw fail("Expecting property name enclosed in double quotes")
            parseString()
            skipWhitespace()
            expect(':', "Expecting ':' delimiter")
            skipWhitespace()
            parseValue()
            skipWhitespace()
            when (peek()) {
                ',' -> index++

                '}' -> {
                    index++
                    return
                }

                else -> throw fail("Expecting ',' delimiter")
            }
        }
    }

    private fun parseArray() {
        expect('[', "Expecting '['")
        skipWhitespace()
        if (peek() == ']') {
            index++
            return
        }
        while (true) {
            skipWhitespace()
            parseValue()
            skipWhitespace()
            when (peek()) {
                ',' -> index++

                ']' -> {
                    index++
                    return
                }

                else -> throw fail("Expecting ',' delimiter")
            }
        }
    }

    private fun parseString() {
        expect('"', "Expecting string")
        while (index < text.length) {
            val char = text[index]
            when (char) {
                '"' -> {
                    index++
                    return
                }

                '\\' -> {
                    index++
                    if (index >= text.length) throw fail("Unterminated string starting at")
                    val esc = text[index]
                    if (esc == 'u') {
                        val hexEnd = index + 5
                        if (hexEnd > text.length ||
                            !text.substring(index + 1, hexEnd).all {
                                it.isDigit() || it in 'a'..'f' || it in 'A'..'F'
                            }
                        ) {
                            throw fail("Invalid unicode escape")
                        }
                        index = hexEnd
                    } else if (esc in "\"\\/bfnrt") {
                        index++
                    } else {
                        throw fail("Invalid escape")
                    }
                }

                '\n', '\r' -> throw fail("Unterminated string starting at")

                else -> {
                    if (char.code < 0x20) throw fail("Invalid control character at")
                    index++
                }
            }
        }
        throw fail("Unterminated string starting at")
    }

    private fun parseNumber() {
        val start = index
        if (peek() == '-') index++
        if (peek() == '0') {
            index++
        } else if (peek() in '1'..'9') {
            while (peek().isDigit()) index++
        } else {
            throw fail("Expecting value")
        }
        if (peek() == '.') {
            index++
            if (!peek().isDigit()) throw fail("Expecting digit after decimal point")
            while (peek().isDigit()) index++
        }
        if (peek() == 'e' || peek() == 'E') {
            index++
            if (peek() == '+' || peek() == '-') index++
            if (!peek().isDigit()) throw fail("Expecting digit in exponent")
            while (peek().isDigit()) index++
        }
        if (index == start) throw fail("Expecting value")
    }
}

internal fun strictJsonError(text: String): String? = StrictJsonParser(text).parse()

internal fun lintConfigErrors(root: java.io.File, files: List<java.io.File>): List<Pair<String, String>> {
    val errors = mutableListOf<Pair<String, String>>()
    for (path in files) {
        if (path.name !in LINT_CONFIGS) continue
        val relative = try {
            path.relativeTo(root).invariantSeparatorsPath
        } catch (_: IllegalArgumentException) {
            path.absolutePath
        }
        val text = try {
            path.readText()
        } catch (error: Exception) {
            errors.add(relative to error.message.orEmpty())
            continue
        }
        val parseError = strictJsonError(stripJsonc(text))
        if (parseError != null) errors.add(relative to parseError)
    }
    return errors
}

/** Lines opening a _blank anchor without rel=noopener on the same line. */
internal fun targetBlankViolations(root: java.io.File, files: List<java.io.File>): List<Pair<String, Int>> {
    val violations = mutableListOf<Pair<String, Int>>()
    for (path in files) {
        if (suffixOf(path) !in setOf(".ts", ".tsx", ".js", ".html")) continue
        val relative = relativePosix(root, path) ?: continue
        val lines = path.readLines()
        lines.forEachIndexed { index, line ->
            val opensBlank = "target=\"_blank\"" in line || "target='_blank'" in line
            if (!opensBlank) return@forEachIndexed
            val window = lines.subList(maxOf(0, index - 1), minOf(lines.size, index + 4)).joinToString("\n")
            if ("noopener" !in window) {
                violations.add(relative to (index + 1))
            }
        }
    }
    return violations.sortedBy { it.first }
}

/** Lines with an unsafeHTML(...) call and no sanitized:/generated: note within the 4 lines above. */
internal fun unsafeHtmlViolations(root: java.io.File, files: List<java.io.File>): List<Pair<String, Int>> {
    val pattern = Regex("unsafeHTML\\s*\\(")
    val violations = mutableListOf<Pair<String, Int>>()
    for (path in files) {
        if (suffixOf(path) !in setOf(".ts", ".tsx", ".js")) continue
        val relative = relativePosix(root, path) ?: continue
        val lines = path.readLines()
        for ((index, line) in lines.withIndex()) {
            if (!pattern.containsMatchIn(line)) continue
            val window = lines.subList(maxOf(0, index - 4), index + 1).joinToString("\n")
            if ("sanitized:" !in window && "generated:" !in window) {
                violations.add(relative to (index + 1))
            }
        }
    }
    return violations.sortedBy { it.first }
}
