package workbench

/*
 * Repo hygiene checks ported from lockfile_test.py, code_hygiene_test.py,
 * ui_pg_test.py, and baseball_sync_test.py. The hygiene scans warn rather
 * than fail (matching the Python convention); the lockfile, ui-pg, and
 * baseball checks return problems the tests assert on.
 */

private val HYGIENE_SKIP_DIRS: Set<String> = setOf(".git", "build", "coverage", "dist", "node_modules", "out", "target")
private val HYGIENE_FORBIDDEN: List<Regex> = listOf(
    Regex("\\blocalhost\\b"),
    Regex("\\b127\\.0\\.0\\.1\\b"),
    Regex("\\b0\\.0\\.0\\.0\\b"),
)

/** Files under root, never descending into skipped directory names (node_modules/build trees dominate walk time). */
internal fun prunedWalk(root: java.io.File, skipDirs: Set<String>): Sequence<java.io.File> = root.walkTopDown()
    .onEnter { dir -> dir == root || !dir.isDirectory || dir.name !in skipDirs }
    .filter { it.isFile }

internal fun stripLineComment(line: String): String {
    val index = line.indexOf("//")
    return if (index >= 0) line.substring(0, index) else line
}

/** (relative path, line number, code) hits for hardcoded environment values in non-test Kotlin. */
internal fun hardcodedEnvHits(root: java.io.File): List<String> {
    val hits = mutableListOf<String>()
    prunedWalk(root, HYGIENE_SKIP_DIRS)
        .filter { it.name.endsWith(".kt") }
        .forEach { path ->
            val relative = path.relativeTo(root)
            val parts = relative.path.split(java.io.File.separatorChar)
            if (parts.any { it in HYGIENE_SKIP_DIRS }) return@forEach
            if (parts.any { it == "test" }) return@forEach
            path.readLines().forEachIndexed { index, rawLine ->
                val code = stripLineComment(rawLine)
                if (HYGIENE_FORBIDDEN.any { it.containsMatchIn(code) }) {
                    hits.add("${relative.invariantSeparatorsPath}:${index + 1}: ${code.trim()}")
                }
            }
        }
    return hits
}

/** Non-test .ts files outside API services (the UI trees). */
internal fun uiTypeScriptFiles(root: java.io.File): List<java.io.File> = root.walkTopDown()
    .filter { it.isFile && it.name.endsWith(".ts") }
    .filter { path ->
        val parts = path.relativeTo(root).path.split(java.io.File.separatorChar)
        parts.none { it in HYGIENE_SKIP_DIRS } && "api" !in parts
    }
    .toList()

private val PG_IMPORT: Regex = Regex("from\\s+['\"]pg['\"]|require\\s*\\(\\s*['\"]pg['\"]")

/** UI files importing the Node Postgres client, which must never reach the browser trees. */
internal fun pgImportHits(root: java.io.File): List<String> = uiTypeScriptFiles(root)
    .filter { PG_IMPORT.containsMatchIn(it.readText()) }
    .map { it.relativeTo(root).invariantSeparatorsPath }

private val BASEBALL_POINTS: Regex = Regex("(\\d):\\s*\\{\\s*x:\\s*(\\d+),\\s*y:\\s*(\\d+)\\s*\\}")

internal fun baseballPoints(root: java.io.File): Map<Int, Pair<Int, Int>> {
    val pathFile = java.io.File(root, "apps/baseball/src/local-game/box-score/scorebook-path.ts")
    return BASEBALL_POINTS.findAll(pathFile.readText())
        .associate { match ->
            match.groupValues[1].toInt() to (match.groupValues[2].toInt() to match.groupValues[3].toInt())
        }
}

internal fun baseballAxis(root: java.io.File, kind: String): Map<Int, Int> {
    val grid = java.io.File(root, "apps/baseball/src/widgets/scorebook/baseball-scorebook-grid.ts")
    val text = grid.readText()
    val axis = if (kind.endsWith("X")) "x" else "y"
    val start = text.indexOf("function $kind(")
    require(start >= 0) { "function $kind not found in baseball-scorebook-grid.ts" }
    val segment = text.substring(start, text.indexOf("\n}", start))
    val match = Regex("SCOREBOOK_BASE_POINTS\\[base\\]\\?\\.$axis \\?\\? (\\w+)").find(segment)
        ?: error("SCOREBOOK_BASE_POINTS fallback not found in $kind")
    val constMatch = Regex("const ${match.groupValues[1]} = (\\d+);").find(text)
        ?: error("fallback constant ${match.groupValues[1]} not found")
    val points = baseballPoints(root)
    val index = if (axis == "x") 0 else 1
    val cases = mutableMapOf<Int, Int>()
    for (base in listOf(1, 2, 3)) {
        val point = points[base] ?: error("base $base missing from scorebook-path.ts")
        cases[base] = if (index == 0) point.first else point.second
    }
    cases[4] = constMatch.groupValues[1].toInt()
    return cases
}

/** Problems when the grid arc endpoints disagree with the pure path table. */
internal fun baseballSyncProblems(root: java.io.File): List<String> {
    val problems = mutableListOf<String>()
    val points = baseballPoints(root)
    val xs = baseballAxis(root, "basePointX")
    val ys = baseballAxis(root, "basePointY")
    if (points.keys != setOf(1, 2, 3, 4)) problems.add("scorebook-path bases are ${points.keys}, expected 1-4")
    for (base in listOf(1, 2, 3, 4)) {
        val expected = points[base]
        val actual = (xs[base] ?: -1) to (ys[base] ?: -1)
        if (expected != actual) problems.add("base $base: path table $expected != grid $actual")
    }
    return problems
}

// --- Lockfile native bindings -------------------------------------------------

val NATIVE_BINDINGS: Map<String, Map<String, String>> = mapOf(
    "node_modules/rollup" to mapOf(
        "linux-x64" to "@rollup/rollup-linux-x64-gnu",
        "win32-x64" to "@rollup/rollup-win32-x64-msvc",
    ),
    "node_modules/esbuild" to mapOf(
        "linux-x64" to "@esbuild/linux-x64",
        "win32-x64" to "@esbuild/win32-x64",
    ),
)

internal fun lockfilePackages(root: java.io.File): Map<String, Map<*, *>> {
    val lock = java.io.File(root, "package-lock.json")
    if (!lock.isFile) return emptyMap()
    val parsed = groovy.json.JsonSlurper().parse(lock) as? Map<*, *>
        ?: error("package-lock.json must be an object")
    val packages = parsed["packages"] as? Map<*, *> ?: error("package-lock.json.packages missing")
    return packages.entries.associate { it.key.toString() to (it.value as? Map<*, *> ?: emptyMap<Any, Any>()) }
}

/** Lockfile problems: missing platform bindings, non-optional bindings, unrecorded optional deps. */
internal fun lockfileProblems(packages: Map<String, Map<*, *>>): List<String> {
    if (packages.isEmpty()) return emptyList()
    val problems = mutableListOf<String>()
    val missing = mutableListOf<String>()
    for ((host, bindings) in NATIVE_BINDINGS) {
        if (host !in packages) problems.add("$host is not in the lockfile")
        for ((platform, pkg) in bindings) {
            if ("node_modules/$pkg" !in packages) missing.add("$pkg ($platform, for $host)")
            val entry = packages["node_modules/$pkg"]
            if (entry != null && entry["optional"] != true) {
                problems.add(
                    "$pkg is no longer optional; npm will try to install it on platforms it does not build for",
                )
            }
        }
        val hostEntry = packages[host]
        val declared = hostEntry?.get("optionalDependencies") as? Map<*, *>
        if (declared.isNullOrEmpty()) {
            problems.add("$host declares no optional dependencies (the lockfile guard would pass vacuously)")
        } else {
            for (pkg in bindings.values) {
                if (pkg !in declared.keys.map { it.toString() }) {
                    problems.add("$pkg is not an optional dependency of $host in the lockfile")
                }
            }
        }
    }
    if (missing.isNotEmpty()) {
        problems.add(
            "lockfile is missing native optional dependencies: " + missing.joinToString(", "),
        )
    }
    return problems
}

/** Component files (custom element registrations) missing their HTMLElementTagNameMap declaration. */
internal fun tagNameMapMissing(root: java.io.File): List<String> {
    val missing = mutableListOf<String>()
    prunedWalk(root, HYGIENE_SKIP_DIRS)
        .filter { it.name.endsWith(".ts") }
        .forEach { path ->
            val parts = path.relativeTo(root).path.split(java.io.File.separatorChar)
            if (parts.any { it in HYGIENE_SKIP_DIRS }) return@forEach
            if (path.name.contains(".test.") || path.name.contains(".spec.")) return@forEach
            val text = path.readText()
            val registers = "@customElement(" in text || "customElements.define(" in text
            if (registers && "HTMLElementTagNameMap" !in text) {
                missing.add(path.relativeTo(root).invariantSeparatorsPath)
            }
        }
    return missing.sorted()
}

/** Lines with an <img> tag and no alt= on the same line, outside scripts/tests (warn-only scan). */
internal fun imgAltMissing(root: java.io.File): List<String> {
    val hits = mutableListOf<String>()
    for (rootName in listOf("apps", "packages", "libs")) {
        val dir = java.io.File(root, rootName)
        if (!dir.isDirectory) continue
        prunedWalk(dir, HYGIENE_SKIP_DIRS + setOf("scripts", "test", "tests", "e2e"))
            .filter { it.name.endsWith(".ts") }
            .forEach { path ->
                val parts = path.relativeTo(root).path.split(java.io.File.separatorChar)
                if (parts.any {
                        it in HYGIENE_SKIP_DIRS || it in setOf("scripts", "test", "tests", "e2e")
                    }
                ) {
                    return@forEach
                }
                if (path.name.endsWith(".d.ts") || path.name.contains(".test.") ||
                    path.name.contains(".spec.")
                ) {
                    return@forEach
                }
                path.readLines().forEachIndexed { index, line ->
                    if ("<img" in line && "alt=" !in line) {
                        hits.add("${path.relativeTo(root).invariantSeparatorsPath}:${index + 1}")
                    }
                }
            }
    }
    return hits.sorted()
}
