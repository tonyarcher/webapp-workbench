package workbench

/*
 * Reading the claims a doc makes, and deciding whether they still hold.
 * Ported from tools/doc_claims.py; the extraction patterns are identical so
 * the same tokens count as claims. Generated output is decided by git's
 * ignore rules (check-ignore with argv paths, never stdin), so a fresh clone
 * is judged the same as a built tree.
 */

val DOC_SKIP_DIRS: Set<String> = setOf(
    ".git", ".gradle", ".kotlin", ".mypy_cache", ".ruff_cache", "__pycache__",
    "build", "coverage", "dist", "node_modules", "out", "target",
)

private val DOC_NAMES: List<String> = listOf("AGENTS.md", "README.md")
private val FILE_EXT: String =
    "(?:ts|tsx|kt|kts|json|jsonc|yml|yaml|md|js|mjs|cjs|py|css|html|conf|template|sh|bash|ps1|sql|xml|properties|toml|txt)"
val BACKTICKED: Regex = Regex("`([^`\\n]+)`")
private val IS_FILE_PATH: Regex = Regex("\\.$FILE_EXT$")
private val NOT_A_PATH: Regex = Regex("[<>*" + '$' + "{}()|\\\\]|\\.\\.\\.|\\s")
val NPM_RUN_CLAIM: Regex = Regex("npm run ([A-Za-z0-9:_-]+)")
val GRADLE_TASK_CLAIM: Regex = Regex("gradlew ([A-Za-z][A-Za-z0-9]*)")
val COUNT_BARE_CLAIM: Regex = Regex("\\b(\\d+)\\s+((?:apps|packages|workspaces|services|endpoints|routes))\\b")

/** Docs may assert a file does not exist, naming it to deny it; every entry states why. */
val DOC_NEGATED: Map<Pair<String, String>, String> = mapOf(
    ("apps/radio-station/AGENTS.md" to "api/AGENTS.md") to
        "the doc states there is no separate api/AGENTS.md, naming the path to deny it",
)

const val DOC_MIN_PATHS = 40
const val DOC_MIN_SCRIPTS = 10
const val DOC_MIN_TASKS = 8

private const val GIT_CHECK_CHUNK = 100
private const val GIT_CHECK_TIMEOUT_SECONDS = 60L

/** (dir, subdir names pruned of skip dirs, file names) for real source dirs. */
internal fun docWalk(root: java.io.File): List<Triple<java.io.File, List<String>, List<String>>> {
    val out = mutableListOf<Triple<java.io.File, List<String>, List<String>>>()
    fun visit(dir: java.io.File) {
        val children = dir.listFiles()?.sortedBy { it.name } ?: return
        val dirs = children.filter { it.isDirectory && it.name !in DOC_SKIP_DIRS }
        val files = children.filter { it.isFile }
        out.add(Triple(dir, dirs.map { it.name }, files.map { it.name }))
        dirs.forEach { visit(it) }
    }
    visit(root)
    return out
}

/** Every AGENTS.md and README.md in the repo, excluding generated trees. */
internal fun docFiles(root: java.io.File): List<java.io.File> {
    val withPaths = mutableListOf<java.io.File>()
    for ((dir, _, _) in docWalk(root)) {
        for (name in DOC_NAMES) {
            val candidate = java.io.File(dir, name)
            if (candidate.isFile) withPaths.add(candidate)
        }
    }
    return withPaths.sortedBy { it.invariantSeparatorsPath(root) }
}

private fun java.io.File.invariantSeparatorsPath(root: java.io.File): String = relativeTo(root).invariantSeparatorsPath

internal fun readDoc(doc: java.io.File): String = doc.readText()

/** Repo-relative posix paths of every real file and directory (generated trees pruned). */
internal fun repoEntries(root: java.io.File): Set<String> {
    val entries = mutableSetOf<String>()
    for ((dir, subdirs, files) in docWalk(root)) {
        val rel = dir.relativeTo(root).invariantSeparatorsPath
        val base = if (rel == ".") "" else "$rel/"
        files.forEach { entries.add(base + it) }
        subdirs.forEach { entries.add(base + it) }
    }
    return entries
}

/** Every script name declared by any package.json in the repo. */
internal fun npmScriptNames(root: java.io.File): Set<String> {
    val names = mutableSetOf<String>()
    for ((dir, _, files) in docWalk(root)) {
        if ("package.json" !in files) continue
        val raw = try {
            packageJson(java.io.File(dir, "package.json"))
        } catch (_: Exception) {
            null
        } ?: continue
        val scripts = raw["scripts"] as? Map<*, *> ?: continue
        scripts.keys.forEach { names.add(it.toString()) }
    }
    return names
}

/** The app count, as the repo itself derives it (apps.json is the source). */
internal fun catalogAppCount(root: java.io.File): Int {
    val catalog = try {
        groovy.json.JsonSlurper().parse(java.io.File(root, "apps.json"))
    } catch (_: Exception) {
        return 0
    }
    val apps = (catalog as? Map<*, *>)?.get("apps") as? List<*> ?: return 0
    return apps.size
}

private val COMMAND_PREFIXES: List<String> = listOf(
    "source ",
    "bash ",
    "sh ",
    "./",
    "python ",
    "python3 ",
    "npm ",
    "node ",
)

/** Drop a leading shell launcher, so `source x/y.sh` yields `x/y.sh`. */
internal fun stripCommandPrefix(raw: String): String {
    for (prefix in COMMAND_PREFIXES) {
        if (raw.startsWith(prefix)) return raw.substring(prefix.length)
    }
    return raw
}

/** Backticked tokens in one doc that assert a repo path exists. */
internal fun pathClaims(doc: java.io.File): Set<String> {
    val claims = mutableSetOf<String>()
    for (match in BACKTICKED.findAll(readDoc(doc))) {
        val token = stripCommandPrefix(match.groupValues[1])
        if ("/" !in token || !IS_FILE_PATH.containsMatchIn(token)) continue
        if (NOT_A_PATH.containsMatchIn(token) || token.startsWith("/") || ":" in token) continue
        claims.add(token.removePrefix("./"))
    }
    return claims
}

/** Backticked globs in one doc, reduced to the directory they must sit in. */
internal fun globClaims(doc: java.io.File): Set<String> {
    val claims = mutableSetOf<String>()
    for (match in BACKTICKED.findAll(readDoc(doc))) {
        val token = stripCommandPrefix(match.groupValues[1])
        if ("*" !in token || token.startsWith("/") || ":" in token) continue
        if (NOT_A_PATH.replace(token, " ") != token.replace("*", " ")) continue
        val head = token.substringBefore("*")
        if ("/" !in head || head.any { it.isWhitespace() }) continue
        val prefix = head.substringBeforeLast("/")
        if (prefix.isNotEmpty()) claims.add(prefix)
    }
    return claims
}

/** Canonical when the OS allows it; normalized absolute path when the 260-char Windows limit bites. */
internal fun canonicalOrNormalized(file: java.io.File): java.io.File = try {
    file.canonicalFile
} catch (_: Exception) {
    try {
        file.absoluteFile.toPath().normalize().toFile()
    } catch (_: Exception) {
        file.absoluteFile
    }
}

/** True when the token names a real file or directory (doc-relative or suffix reading). */
internal fun docResolves(root: java.io.File, doc: java.io.File, token: String, entries: Set<String>): Boolean {
    val tail = "/$token"
    if (entries.any { it == token || it.endsWith(tail) }) return true
    val target = canonicalOrNormalized(java.io.File(doc.parentFile, token))
    val rootCanonical = canonicalOrNormalized(root)
    if (!target.toPath().startsWith(rootCanonical.toPath())) return false
    return target.relativeTo(rootCanonical).invariantSeparatorsPath in entries
}

/** Which of these paths git's ignore rules exclude (argv paths, never stdin, 60s cap per chunk). */
internal fun ignoredPaths(root: java.io.File, candidates: Set<String>): Set<String> {
    val out = mutableSetOf<String>()
    val paths = candidates.sorted()
    for (chunk in paths.chunked(GIT_CHECK_CHUNK)) {
        val process = ProcessBuilder(listOf("git", "check-ignore") + chunk)
            .directory(root)
            .redirectErrorStream(false)
            .start()
        val finished = process.waitFor(GIT_CHECK_TIMEOUT_SECONDS, java.util.concurrent.TimeUnit.SECONDS)
        if (!finished) {
            process.destroyForcibly()
            error(
                "git check-ignore did not finish in ${GIT_CHECK_TIMEOUT_SECONDS}s, so the guard cannot tell generated output from source",
            )
        }
        val stdout = process.inputStream.readBytes().decodeToString()
        val stderr = process.errorStream.readBytes().decodeToString()
        val code = process.exitValue()
        if (code !in listOf(0, 1)) {
            error("git check-ignore failed, so the guard cannot tell generated output from source: ${stderr.trim()}")
        }
        stdout.lineSequence().map { it.trim() }.filter { it.isNotEmpty() }.forEach { out.add(it) }
    }
    return out
}

/** The repo-relative paths a doc's token could mean, under both readings. */
internal fun docCandidatePaths(root: java.io.File, doc: java.io.File, token: String): Set<String> {
    val out = mutableSetOf<String>()
    val rootCanonical = canonicalOrNormalized(root)
    for (base in listOf(canonicalOrNormalized(doc.parentFile), rootCanonical)) {
        val resolved = canonicalOrNormalized(java.io.File(base, token))
        if (!resolved.toPath().startsWith(rootCanonical.toPath())) continue
        out.add(resolved.relativeTo(rootCanonical).invariantSeparatorsPath)
    }
    return out
}

/** Paths to ask git about for a glob prefix (trailing slash states directory intent). */
internal fun ignoredPrefixCandidates(root: java.io.File, doc: java.io.File, prefix: String): Set<String> =
    docCandidatePaths(root, doc, prefix).map { "$it/" }.toSet()

/** One report line per name a doc claims that [claimed] rejects. */
internal fun missingDocClaims(
    root: java.io.File,
    docs: List<java.io.File>,
    pattern: Regex,
    claimed: (String) -> Boolean,
    template: (String, String) -> String,
): List<String> = docs.flatMap { doc ->
    val rel = doc.relativeTo(root).invariantSeparatorsPath
    pattern.findAll(readDoc(doc)).map { it.groupValues[1] }.toSet().sorted()
        .filter { name -> !claimed(name) }
        .map { name -> template(rel, name) }
}

/** True when the name is a real script, or a documented prefix template ending in ':'. */
internal fun scriptClaimed(name: String, scripts: Set<String>): Boolean {
    if (name in scripts) return true
    return name.endsWith(":") && scripts.any { it.startsWith(name) }
}

/** Repo-relative dirs holding a Playwright audit config. */
internal fun auditDirs(root: java.io.File): Set<String> {
    val out = mutableSetOf<String>()
    for ((dir, _, files) in docWalk(root)) {
        if ("playwright.config.ts" !in files) continue
        val rel = dir.relativeTo(root).invariantSeparatorsPath
        if (rel != ".") out.add(rel)
    }
    return out
}

/** Values of the dir:/dirs: matrix entries in one workflow job, read line-wise. */
internal fun ciMatrixDirs(text: String, job: String = "a11y"): Set<String> {
    val lines = text.lineSequence().toList()
    val jobHeader = Regex("^    " + Regex.escape(job) + ":\\s*$")
    val start = lines.indexOfFirst { jobHeader.matches(it) }
    if (start < 0) return emptySet()
    var end = lines.size
    for (i in start + 1 until lines.size) {
        if (Regex("^    [A-Za-z]").containsMatchIn(lines[i])) {
            end = i
            break
        }
    }
    val out = mutableSetOf<String>()
    var inList = false
    val groupedPattern = Regex("^\\s*dirs:\\s+(.+?)\\s*$")
    val dirHeader = Regex("^\\s*dir:\\s*$")
    val listItem = Regex("^\\s*-\\s+['\"]?(apps/\\S+?)['\"]?\\s*$")
    for (line in lines.subList(start, end)) {
        val grouped = groupedPattern.find(line)
        if (grouped != null) {
            for (token in grouped.groupValues[1].split(Regex("\\s+"))) {
                val cleaned = token.trim('\'', '"')
                if (Regex("apps/\\S+").matches(cleaned)) out.add(cleaned)
            }
            inList = false
        } else if (dirHeader.matches(line)) {
            inList = true
        } else if (inList) {
            val item = listItem.find(line)
            if (item != null) {
                out.add(item.groupValues[1])
            } else if (line.isNotBlank() && !line.trimStart().startsWith("#")) {
                inList = false
            }
        }
    }
    return out
}
