package workbench

import org.gradle.api.Project

/*
 * The `verify` task driver: file collection, scoped selection, the five
 * built-in config checks, and running every tool spec in order. Ported from
 * tools/verify.py; PASS/FAIL/SKIP/OMIT line formats are unchanged so output
 * reads the same as the Python version.
 */

val VERIFY_SKIP_DIRS: Set<String> = setOf(
    ".git", ".gradle", ".kotlin", ".mypy_cache", ".ruff_cache", "__pycache__",
    "build", "coverage", "dist", "node_modules", "playwright-report", "test-results",
)

const val VERIFY_HELP: String = """
Run every formatter and linter in check mode.

  gradle verify                        run all checks (repo-wide scans included)
  gradle verify -Pfix                  apply the formatters instead of checking
  gradle verify -Pstrict               a missing tool is a failure, not a skip
  gradle verify -Pchanged              check only changed files/workspaces;
                                       repo-wide scans are omitted
  gradle verify -Pmodule=apps/<app>    check one module (comma-separated for several);
                                       combine with -Pchanged to narrow it further

Tools: prettier-format via biome, tsc (via npm), ruff, ty, ktlint, shfmt,
shellcheck, hadolint, yamllint, taplo, sqlfluff, psscriptanalyzer, gitleaks,
osv-scanner, bun audit. Installed by the ops-scripts installers.
Changed scope also honours VERIFY_CHANGED_FILES / VERIFY_CHANGED_FILES_FILE
(explicit JSON list), as the pre-push hook passes one.
"""

/** Every file under `root` minus generated and vendored trees. */
internal fun collectFiles(root: java.io.File): List<java.io.File> {
    val kept = mutableListOf<java.io.File>()
    root.walkTopDown()
        .onEnter { dir -> dir == root || !dir.isDirectory || dir.name !in VERIFY_SKIP_DIRS }
        .forEach { candidate ->
            if (!candidate.isFile) return@forEach
            kept.add(candidate)
        }
    return kept
}

internal fun modulePaths(root: java.io.File, values: List<String>): List<java.io.File> {
    val modules = mutableListOf<java.io.File>()
    val rootCanonical = root.canonicalFile
    for (raw in values) {
        val resolved = java.io.File(rootCanonical, raw).canonicalFile
        val inside = resolved.toPath().startsWith(rootCanonical.toPath())
        if (!inside || !resolved.isDirectory) {
            error("module must be a directory inside the repository: $raw")
        }
        modules.add(resolved)
    }
    return modules
}

internal fun selectedSources(
    root: java.io.File,
    changed: Boolean,
    modules: List<java.io.File>,
    env: Map<String, String> = System.getenv(),
): List<java.io.File> {
    // Scoped with no module: the changed set is the source set directly —
    // collecting the whole tree just to intersect it was the old waste.
    if (changed && modules.isEmpty()) {
        return changedFiles(root, VERIFY_SKIP_DIRS, env)
    }
    val sources = if (modules.isNotEmpty()) {
        modules.flatMap { collectFiles(it) }.distinctBy { it.canonicalPath }.sortedBy { it.path }
    } else {
        collectFiles(root)
    }
    if (!changed) return sources
    val modified = changedFiles(root, VERIFY_SKIP_DIRS, env).map { it.canonicalPath }.toSet()
    return sources.filter { it.canonicalFile.path in modified }
}

/** Run one tool; returns exit code plus trimmed combined output. */
internal fun executeVerifyTool(root: java.io.File, argv: List<String>): Pair<Int, String> {
    // argv[0] is a bare name; CreateProcess does not apply PATHEXT the way
    // shutil.which does, so the .cmd/.bat shim has to be resolved explicitly.
    val resolved = endpointOnPath(argv.first()) ?: argv.first()
    val result = runCapture(root, listOf(resolved) + argv.drop(1))
    val combined = (result.stdout + result.stderr).trim()
    return (if (result.code == -1) 1 else result.code) to combined
}

private fun toolAvailable(tool: String): Boolean = endpointOnPath(tool) != null

private fun reportMaxLines(sources: List<java.io.File>): String? {
    val long = overlong(sources)
    return if (long.isNotEmpty()) {
        println("FAIL max-lines (over $MAX_FILE_LINES lines)")
        long.forEach { (path, lines) -> println("  ${lines.toString().padStart(5)}  $path") }
        "max-lines"
    } else {
        println("PASS max-lines (nothing over $MAX_FILE_LINES lines)")
        null
    }
}

private fun reportMaxFiles(root: java.io.File, sources: List<java.io.File>): String? {
    val full = overfullFolders(root, sources)
    return if (full.isNotEmpty()) {
        println("FAIL max-files-per-folder (over $MAX_FILES_PER_FOLDER files)")
        full.forEach { (path, count) -> println("  ${count.toString().padStart(5)}  $path") }
        "max-files-per-folder"
    } else {
        println("PASS max-files-per-folder (nothing over $MAX_FILES_PER_FOLDER files)")
        null
    }
}

private fun reportTestSleep(root: java.io.File, sources: List<java.io.File>): String? {
    val sleeps = testSleepViolations(root, sources)
    return if (sleeps.isNotEmpty()) {
        println("FAIL no-test-sleep (sleep calls in test files)")
        sleeps.forEach { (path, count) -> println("  ${count.toString().padStart(5)}  $path") }
        println("  Wait on events, latches, or conditions instead of sleeping.")
        "no-test-sleep"
    } else {
        println("PASS no-test-sleep (no sleep calls in test files)")
        null
    }
}

private fun reportReturnHtml(root: java.io.File, sources: List<java.io.File>): String? {
    val baseline = try {
        loadReturnHtmlBaseline(root)
    } catch (error: Exception) {
        println("FAIL return-html-baseline (${error.message})")
        return "return-html-baseline"
    }
    val mismatched = returnHtmlViolations(root, sources, baseline)
    return if (mismatched.isNotEmpty()) {
        println("FAIL return-html-baseline (return html differs from baseline)")
        mismatched.forEach { (path, count, allowed) ->
            if (count > allowed) {
                println("  ${count.toString().padStart(5)} > ${allowed.toString().padStart(5)}  $path")
            } else {
                println("  baseline ${allowed.toString().padStart(5)} > actual ${count.toString().padStart(5)}  $path")
            }
        }
        println("  Convert returns to named locals and shrink the baseline.")
        "return-html-baseline"
    } else {
        println("PASS return-html-baseline (no file over its baseline)")
        null
    }
}
private fun reportApiLimitGuards(root: java.io.File, sources: List<java.io.File>): String? {
    val violations = apiLimitGuardViolations(root, sources)
    return if (violations.isNotEmpty()) {
        println("FAIL api-limit-guards (unbounded Int limits or interpolated @Query in Kotlin APIs)")
        violations.forEach { println("  $it") }
        "api-limit-guards"
    } else {
        println("PASS api-limit-guards (Jakarta @Max on Int limits, no interpolated @Query)")
        null
    }
}

private fun reportKotlinSystemOut(root: java.io.File, sources: List<java.io.File>): String? {
    val baseline = try {
        loadKotlinSystemOutBaseline(root)
    } catch (error: Exception) {
        println("FAIL kotlin-system-out (${error.message})")
        return "kotlin-system-out"
    }
    val mismatched = kotlinSystemOutViolations(root, sources, baseline)
    return if (mismatched.isNotEmpty()) {
        println("FAIL kotlin-system-out (System.out/err or print/println in Kotlin main sources differs from baseline)")
        mismatched.forEach { (path, count, allowed) ->
            if (count > allowed) {
                println("  ${count.toString().padStart(5)} > ${allowed.toString().padStart(5)}  $path")
            } else {
                println("  baseline ${allowed.toString().padStart(5)} > actual ${count.toString().padStart(5)}  $path")
            }
        }
        println("  Use SLF4J LoggerFactory.getLogger(...) instead of System.out/err or print/println.")
        "kotlin-system-out"
    } else {
        println("PASS kotlin-system-out (no System.out/err or print/println in Kotlin main sources)")
        null
    }
}

private fun reportUnsafeHtml(root: java.io.File, sources: List<java.io.File>): String? {
    val violations = unsafeHtmlViolations(root, sources)
    return if (violations.isNotEmpty()) {
        println("FAIL unsafe-html-note (unsafeHTML without a sanitized:/generated: note)")
        violations.forEach { (path, line) -> println("  $path:$line") }
        "unsafe-html-note"
    } else {
        println("PASS unsafe-html-note")
        null
    }
}

/** Warn-only backlog scans (tag-name-map declarations, img alt): printed, never gated. */
private fun reportWarnings(root: java.io.File) {
    val tagMap = tagNameMapMissing(root)
    if (tagMap.isNotEmpty()) {
        println("WARN tag-name-map (${tagMap.size} component files without HTMLElementTagNameMap)")
        tagMap.forEach { println("  $it") }
    }
    val imgs = imgAltMissing(root)
    if (imgs.isNotEmpty()) {
        println("WARN img-alt (${imgs.size} img tags without alt=)")
        imgs.forEach { println("  $it") }
    }
}

private fun reportTargetBlank(root: java.io.File, sources: List<java.io.File>): String? {
    val violations = targetBlankViolations(root, sources)
    return if (violations.isNotEmpty()) {
        println("FAIL target-blank-rel (target=_blank anchors without rel=noopener)")
        violations.forEach { (path, line) -> println("  $path:$line") }
        "target-blank-rel"
    } else {
        println("PASS target-blank-rel")
        null
    }
}

private fun reportOxlintConfig(root: java.io.File, sources: List<java.io.File>): String? {
    val broken = lintConfigErrors(root, sources)
    return if (broken.isNotEmpty()) {
        println("FAIL oxlint-config")
        broken.forEach { (path, message) -> println("  $path: $message") }
        "oxlint-config"
    } else {
        println("PASS oxlint-config")
        null
    }
}

/** Run every check; returns the process exit code (0 pass, 1 fail). */
internal fun runVerifyChecks(
    root: java.io.File,
    sources: List<java.io.File>,
    fix: Boolean,
    strict: Boolean,
    scoped: Boolean,
): Int {
    val missing = mutableListOf<String>()
    val failed = mutableListOf<String>()
    listOf(
        reportMaxLines(sources),
        reportMaxFiles(root, sources),
        reportTestSleep(root, sources),
        reportReturnHtml(root, sources),
        reportKotlinSystemOut(root, sources),
        reportApiLimitGuards(root, sources),
        reportOxlintConfig(root, sources),
        reportUnsafeHtml(root, sources),
        reportTargetBlank(root, sources),
    ).filterNotNull().forEach { failed.add(it) }
    reportWarnings(root)
    // Tool specs are independent processes: run up to four at once, but
    // report in spec order so output stays stable and diffable.
    val specs = verifySpecs(root, sources, fix, scoped)
    val pool = java.util.concurrent.Executors.newFixedThreadPool(4)
    try {
        val futures = specs.map { check ->
            if (toolAvailable(check.tool)) {
                pool.submit<Pair<Int, String>> { executeVerifyTool(root, check.argv) }
            } else {
                null
            }
        }
        specs.forEachIndexed { index, check ->
            val future = futures[index]
            if (future == null) {
                println("SKIP ${check.label} (${check.tool} not on PATH)")
                missing.add(check.label)
            } else {
                val (code, output) = future.get()
                if (code == 0) {
                    println("PASS ${check.label}")
                } else {
                    println("FAIL ${check.label}")
                    failed.add(check.label)
                    if (output.isNotEmpty()) println(output)
                }
            }
        }
    } finally {
        pool.shutdown()
    }
    val omitted = if (scoped) GLOBAL_SCANS.size else 0
    if (scoped) {
        GLOBAL_SCANS.forEach { check ->
            println("OMIT ${check.label} (repo-wide scan; run without -Pchanged/-Pmodule)")
        }
    }
    println()
    println("${failed.size} failed, ${missing.size} skipped, $omitted repo-wide scans omitted")
    if (missing.isNotEmpty()) {
        println("skipped (install via ops-scripts): " + missing.joinToString(", "))
    }
    if (failed.isNotEmpty()) return 1
    return if (strict && missing.isNotEmpty()) 1 else 0
}

private fun expandToModules(root: java.io.File, files: List<java.io.File>): List<java.io.File> {
    val roots = files.mapNotNull { file ->
        val rel = file.relativeTo(root).invariantSeparatorsPath
        val parts = rel.split("/")
        when {
            parts.size >= 2 && parts[0] == "apps" -> java.io.File(root, "apps/${parts[1]}")
            parts.size >= 2 && parts[0] == "buildSrc" -> java.io.File(root, "buildSrc")
            parts.isNotEmpty() -> java.io.File(root, parts[0])
            else -> null
        }
    }.distinct()
    if (roots.isEmpty()) return files
    return roots.flatMap { collectFiles(it) }.distinctBy { it.canonicalPath }.sortedBy { it.path }
}

/** Gradle entry point: read verify properties and run the selected checks. */
fun Project.runVerify(): Int {
    val fix = findProperty("fix") != null
    val strict = findProperty("strict") != null
    val changedRaw = findProperty("changed")
    val changed = changedRaw != null
    val changedModules = changed && (changedRaw as? String)?.trim()?.lowercase() in setOf("module", "modules")
    val moduleRaw = (findProperty("module") as String?) ?: ""
    val moduleValues = moduleRaw.split(",").map { it.trim() }.filter { it.isNotEmpty() }
    val modules = modulePaths(rootDir, moduleValues)
    val scoped = changed || modules.isNotEmpty()
    // -PchangedFile beats the env var: a warm daemon's environment is frozen
    // at daemon start, so the pre-push child step passes the path as a property.
    val env = System.getenv().toMutableMap()
    (findProperty("changedFile") as? String)?.let { env["VERIFY_CHANGED_FILES_FILE"] = it }
    val selected = selectedSources(rootDir, changed, modules, env)
    val sources = if (changedModules) expandToModules(rootDir, selected) else selected
    val scope = when {
        changedModules -> "changed-modules"
        scoped -> "scoped"
        else -> "repository"
    }
    println("Scope: ${sources.size} files ($scope)")
    return runVerifyChecks(rootDir, sources, fix, strict, scoped)
}
