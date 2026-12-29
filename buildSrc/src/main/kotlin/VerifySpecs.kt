package workbench

/*
 * Check-spec assembly for the `verify` task: which tool runs on which files.
 * Ported from tools/verify_specs.py; suffix sets and argv shapes are identical
 * so the same tools run with the same arguments as the Python version.
 */

data class VerifyCheck(val label: String, val tool: String, val argv: List<String>)

val GLOBAL_SCANS: List<VerifyCheck> = listOf(
    VerifyCheck("gitleaks", "gitleaks", listOf("gitleaks", "detect", "--no-banner", "--redact")),
    VerifyCheck("osv-scanner", "osv-scanner", listOf("osv-scanner", "-r", ".")),
    VerifyCheck("npm-audit", "bun", listOf("bun", "audit", "--omit=dev", "--audit-level=high")),
)

// Rough ceiling on one command line. A .bat/.cmd shim routes through cmd.exe,
// which caps near 8k characters, so paths are packed by length not by count.
const val VERIFY_ARG_BUDGET = 5000

val TOML_SUFFIXES: Set<String> = setOf(".toml")
val TYPESCRIPT_SUFFIXES: Set<String> = setOf(".ts", ".tsx", ".js", ".mjs", ".cjs")
val PRETTIER_SUFFIXES: Set<String> = setOf(
    ".ts", ".tsx", ".js", ".mjs", ".cjs", ".json", ".jsonc", ".css", ".scss",
    ".less", ".html", ".md", ".mdx", ".yaml", ".yml",
)
val KOTLIN_SUFFIXES: Set<String> = setOf(".kt", ".kts")
val SHELL_SUFFIXES: Set<String> = setOf(".sh", ".bash")
val SQL_SUFFIXES: Set<String> = setOf(".sql")
val YAML_SUFFIXES: Set<String> = setOf(".yml", ".yaml")
val POWERSHELL_SUFFIXES: Set<String> = setOf(".ps1", ".psm1")
val BLOOD_SUFFIXES: Set<String> = setOf(".blood")

internal fun suffixOf(file: java.io.File): String = file.extension.lowercase().let { if (it.isEmpty()) "" else ".$it" }

internal fun bySuffix(files: List<java.io.File>, suffixes: Set<String>): List<String> =
    files.filter { suffixOf(it) in suffixes }.map { it.absolutePath }

internal fun namedFiles(files: List<java.io.File>, names: Set<String>): List<String> =
    files.filter { it.name in names }.map { it.absolutePath }

/** Single-quote a path for an inline PowerShell string literal. */
internal fun psQuote(path: String): String = "'" + path.replace("'", "''") + "'"

/** One pwsh invocation that analyses every PowerShell file at once. */
internal fun analyzerArgv(paths: List<String>, settings: String?): List<String> {
    val listed = paths.joinToString(", ") { psQuote(it) }
    val extra = if (settings != null) " -Settings " + psQuote(settings) else ""
    val call = " | ForEach-Object { Invoke-ScriptAnalyzer -Path \$_" + extra + " }); "
    val scan = "\$r = @(" + listed + call
    val report = "\$r | Format-Table RuleName,Severity,ScriptName,Line -AutoSize | Out-String "
    val script = scan + report + "| Write-Host; if (\$r.Count -gt 0) { exit 1 }; exit 0"
    return listOf("pwsh", "-NoProfile", "-Command", script)
}

/** The repo's PSScriptAnalyzer settings file, when it has one. */
internal fun analyzerSettings(root: java.io.File): String? {
    val candidates = listOf(
        java.io.File(root, "PSScriptAnalyzerSettings.psd1"),
        java.io.File(root, "windows/PSScriptAnalyzerSettings.psd1"),
    )
    return candidates.firstOrNull { it.isFile }?.absolutePath
}

/** One check per batch of paths, so no single command line overflows. */
internal fun multi(label: String, tool: String, head: List<String>, paths: List<String>): List<VerifyCheck> {
    if (paths.isEmpty()) return emptyList()
    val fixed = head.sumOf { it.length }
    val groups = mutableListOf<MutableList<String>>()
    var current = mutableListOf<String>()
    var used = fixed
    for (path in paths) {
        if (current.isNotEmpty() && used + path.length > VERIFY_ARG_BUDGET) {
            groups.add(current)
            current = mutableListOf()
            used = fixed
        }
        current.add(path)
        used += path.length + 1
    }
    if (current.isNotEmpty()) groups.add(current)
    val total = groups.size
    return groups.mapIndexed { index, group ->
        val name = if (total == 1) label else "$label[${index + 1}]"
        VerifyCheck(name, tool, head + group)
    }
}

internal fun verifySpecs(
    root: java.io.File,
    files: List<java.io.File>,
    fix: Boolean,
    scoped: Boolean = false,
): List<VerifyCheck> {
    val config = java.io.File(root, ".sqlfluff").absolutePath
    val flag = if (fix) listOf("-F") else emptyList()
    val edit = if (fix) listOf("-w") else listOf("-d")
    val biomePaths = bySuffix(files, PRETTIER_SUFFIXES)
    val biomeHead = mutableListOf("biome", "format", "--no-errors-on-unmatched")
    if (fix) biomeHead.add("--write")
    val biomeLintHead = listOf("biome", "lint", "--error-on-warnings", "--no-errors-on-unmatched")
    val prettier: List<VerifyCheck> = if (scoped) {
        multi("biome", "biome", biomeHead, biomePaths)
    } else {
        listOf(VerifyCheck("biome", "biome", biomeHead + "."))
    }
    val typechecks: List<VerifyCheck> = if (scoped) {
        workspaceTypechecks(root, files)
    } else {
        run {
            val tool = jsToolCommand()
            listOf(VerifyCheck("tsc", tool, listOf(tool, "run", "typecheck")))
        }
    }
    val biomeLint: List<VerifyCheck> = if (scoped) {
        multi("biome-lint", "biome", biomeLintHead, biomePaths)
    } else {
        listOf(VerifyCheck("biome-lint", "biome", listOf("biome", "lint", ".")))
    }
    val entries = mutableListOf<VerifyCheck>()
    entries.addAll(prettier)
    entries.addAll(biomeLint)
    entries.addAll(typechecks)
    entries.addAll(multi("ktlint", "ktlint", listOf("ktlint") + flag, bySuffix(files, KOTLIN_SUFFIXES)))
    entries.addAll(multi("shfmt", "shfmt", listOf("shfmt") + edit, bySuffix(files, SHELL_SUFFIXES)))
    entries.addAll(multi("shellcheck", "shellcheck", listOf("shellcheck"), bySuffix(files, SHELL_SUFFIXES)))
    entries.addAll(multi("hadolint", "hadolint", listOf("hadolint"), namedFiles(files, setOf("Dockerfile"))))
    entries.addAll(multi("yamllint", "yamllint", listOf("yamllint"), bySuffix(files, YAML_SUFFIXES)))
    if (fix) {
        entries.addAll(multi("taplo", "taplo", listOf("taplo", "fmt"), bySuffix(files, TOML_SUFFIXES)))
        val head = listOf("sqlfluff", "fix", "--config", config)
        entries.addAll(multi("sqlfluff", "sqlfluff", head, bySuffix(files, SQL_SUFFIXES)))
    } else {
        entries.addAll(multi("taplo", "taplo", listOf("taplo", "fmt", "--check"), bySuffix(files, TOML_SUFFIXES)))
        val head = listOf("sqlfluff", "lint", "--config", config)
        entries.addAll(multi("sqlfluff", "sqlfluff", head, bySuffix(files, SQL_SUFFIXES)))
    }
    val powershell = bySuffix(files, POWERSHELL_SUFFIXES)
    if (powershell.isNotEmpty()) {
        entries.add(VerifyCheck("psscriptanalyzer", "pwsh", analyzerArgv(powershell, analyzerSettings(root))))
    }
    // Blood syntax/ownership/lint + policy gate (config-driven ceilings).
    if (bySuffix(files, BLOOD_SUFFIXES).isNotEmpty()) {
        val isWindows = System.getProperty("os.name").lowercase().contains("win")
        val rootStr = if (isWindows) {
            "/mnt/c/" + root.absolutePath.replace('\\', '/').removePrefix("C:/").lowercase()
        } else {
            root.absolutePath
        }
        val script = listOf(
            "export PATH=\$HOME/.blood/bin:\$PATH",
            "cd '$rootStr/apps'",
            "blood pkg fetch",
            "blood lint --format=compact",
            "cd '$rootStr/tools/blood-policy'",
            "blood build -o /tmp/blood-policy-verify",
            "cd '$rootStr'",
            "/tmp/blood-policy-verify apps blood-policy.json",
        ).joinToString("; ")
        val tool = if (isWindows) "wsl" else "bash"
        val argv = if (isWindows) {
            listOf("wsl", "-d", "Ubuntu", "--", "bash", "-lc", script)
        } else {
            listOf("bash", "-lc", script)
        }
        entries.add(VerifyCheck("blood-lint", tool, argv))
    }
    if (!scoped) entries.addAll(GLOBAL_SCANS)
    return entries
}
