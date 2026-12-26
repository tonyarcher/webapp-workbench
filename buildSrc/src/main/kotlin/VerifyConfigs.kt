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

internal fun relativePosix(root: java.io.File, path: java.io.File): String? {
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
private val INT_LIMIT_PARAM: Regex =
    Regex("\\b(?:limit|days|hours|page|count|size|sinceHours|perFeedCap):\\s*(?:Int|Long)\\??")
private val QUERY_INTERPOLATION: Regex = Regex("@Query\\(\\s*\"[^\"]*\\\$")
private val LARGE_FIRST_PAGE: Regex = Regex("PageRequest\\.of\\(\\s*0\\s*,\\s*([0-9_]+)\\)")
private const val MAX_FIRST_PAGE_SIZE = 5_000

/** Kotlin API controllers with an Int limit must declare Jakarta validation on
 * every occurrence, and @Query strings must not interpolate values. */
internal fun apiLimitGuardViolations(root: java.io.File, files: List<java.io.File>): List<String> {
    val violations = mutableListOf<String>()
    for (path in files) {
        if (suffixOf(path) != ".kt") continue
        val relative = relativePosix(root, path) ?: continue
        if (!isKotlinMainSource(relative)) continue
        val text = path.readText()
        if ("@Query(" in text && QUERY_INTERPOLATION.containsMatchIn(text)) {
            violations.add("$relative: @Query interpolates values; use :named parameters")
        }
        for (match in LARGE_FIRST_PAGE.findAll(text)) {
            val size = match.groupValues[1]!!.replace("_", "").toIntOrNull() ?: continue
            if (size >
                MAX_FIRST_PAGE_SIZE
            ) {
                violations.add("$relative: PageRequest first page $size > $MAX_FIRST_PAGE_SIZE")
            }
        }
        if (!relative.contains("/api/src/main/kotlin/") || !relative.endsWith("Controller.kt")) continue
        val lines = text.lines()
        val annotatedParams = lines.mapIndexed { index, line ->
            val isParam = "@RequestParam" in line || (index > 0 && "@RequestParam" in lines[index - 1])
            if (!isParam || !INT_LIMIT_PARAM.containsMatchIn(line)) null else index
        }.filterNotNull()
        if (annotatedParams.isNotEmpty()) {
            if ("@Validated" !in text) violations.add("$relative: numeric request param controller needs @Validated")
            for (index in annotatedParams) {
                val line = lines[index]!!
                val annotated = listOf("@Max(", "@Min(", "@Positive", "@Pattern").any { marker ->
                    marker in line || (index > 0 && marker in lines[index - 1])
                }
                if (!annotated) violations.add(relative + ":" + (index + 1) + ": numeric request param needs @Min/@Max")
            }
        }
    }
    return violations.sorted()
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
