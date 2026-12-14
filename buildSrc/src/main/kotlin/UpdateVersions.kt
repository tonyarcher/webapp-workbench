package workbench

import org.gradle.api.Project

/*
 * Version-pin updates, ported from tools/update_versions.py. Dry-run by
 * default; -Papply writes python+gradle-wrapper pins, -PapplyTypescript,
 * -PapplyActions, -PapplyDocker, -PapplyNpm, -PapplyCi, -PapplyGradle and
 * -PapplyAll widen it per type. -Ptype=<csv> and -Pproject=<csv> select.
 * GITHUB_TOKEN goes only to api.github.com, as before.
 */

val UV_ALL_TYPES: List<String> = listOf(
    "python",
    "gradle-wrapper",
    "typescript",
    "actions",
    "docker",
    "npm",
    "ci",
    "gradle",
)
val UV_PYTHON_PACKAGES: List<String> = listOf("ruff", "ty", "yamllint", "sqlfluff")
const val UV_CI_WORKFLOW = ".github/workflows/ci.yml"
const val UV_GRADLE_PROPERTIES = "gradle/wrapper/gradle-wrapper.properties"
const val UV_USER_AGENT = "webapp-workbench-update-versions"

/** Network fetchers; tests substitute fakes (the Python suite mocked these). */
object VersionFetchers {
    var fetchJson: (String) -> Map<*, *> = { url -> realFetchJson(url) }
    var fetchText: (String) -> String = { url -> realFetchText(url) }
    var fetchJsonList: (String) -> List<*> = { url -> realFetchJsonList(url) }

    fun reset() {
        fetchJson = { url -> realFetchJson(url) }
        fetchText = { url -> realFetchText(url) }
        fetchJsonList = { url -> realFetchJsonList(url) }
    }
}

private fun httpGet(url: String, json: Boolean): String {
    val connection = (java.net.URI.create(url).toURL().openConnection() as java.net.HttpURLConnection).apply {
        connectTimeout = 30000
        readTimeout = 30000
        setRequestProperty("User-Agent", UV_USER_AGENT)
        val token = System.getenv("GITHUB_TOKEN").orEmpty()
        if (token.isNotEmpty() && url.startsWith("https://api.github.com/")) {
            setRequestProperty("Authorization", "Bearer $token")
        }
    }
    check(connection.responseCode == 200) { "GET $url failed with HTTP ${connection.responseCode}" }
    return connection.inputStream.readBytes().decodeToString()
}

internal fun realFetchJson(url: String): Map<*, *> {
    val parsed = groovy.json.JsonSlurper().parseText(httpGet(url, json = true))
    return parsed as? Map<*, *> ?: error("expected JSON object from $url")
}

internal fun realFetchText(url: String): String = httpGet(url, json = false)

internal fun realFetchJsonList(url: String): List<*> {
    val parsed = groovy.json.JsonSlurper().parseText(httpGet(url, json = true))
    return parsed as? List<*> ?: error("expected JSON list from $url")
}

/** One required string field from a JSON object. */
internal fun uvStringField(data: Map<*, *>, key: String): String {
    val value = data[key]
    return value as? String ?: error("missing or non-string field '$key'")
}

// --- python (CI pip pins) ---------------------------------------------------

internal fun latestPypi(packageName: String): String {
    val info = VersionFetchers.fetchJson("https://pypi.org/pypi/$packageName/json")["info"] as? Map<*, *>
        ?: error("missing or non-object field 'info' for $packageName")
    return uvStringField(info, "version")
}

internal fun ciPythonPins(text: String): Map<String, String> {
    for (line in text.lineSequence()) {
        if ("pip install" !in line) continue
        return Regex("\\b(ruff|ty|yamllint|sqlfluff)(?:==([^\\s]+))?").findAll(line)
            .associate { it.groupValues[1] to it.groupValues[2] }
    }
    return emptyMap()
}

internal fun replaceCiPins(text: String, versions: Map<String, String>): String {
    val out = StringBuilder()
    val segments = mutableListOf<String>()
    var segmentStart = 0
    for (i in text.indices) {
        if (text[i] == '\n') {
            segments.add(text.substring(segmentStart, i + 1))
            segmentStart = i + 1
        }
    }
    if (segmentStart < text.length) segments.add(text.substring(segmentStart))
    for (segment in segments) {
        val ending = when {
            segment.endsWith("\r\n") -> "\r\n"
            segment.endsWith("\n") -> "\n"
            else -> ""
        }
        var updated = segment.removeSuffix(ending)
        if ("pip install" in updated) {
            for ((pkg, version) in versions.entries) {
                updated =
                    Regex("\\b" + Regex.escape(pkg) + "(==[^\\s]+)?(?=\\s|$)").replace(updated) { "$pkg==$version" }
            }
        }
        out.append(updated).append(ending)
    }
    return out.toString()
}

internal fun bumpPythonPins(root: java.io.File, apply: Boolean): List<String> {
    val path = java.io.File(root, UV_CI_WORKFLOW)
    val text = path.readText()
    val current = ciPythonPins(text)
    val latest = UV_PYTHON_PACKAGES.associateWith { latestPypi(it) }
    val lines = UV_PYTHON_PACKAGES.map { pkg -> "python $pkg: ${current[pkg] ?: "-"} -> ${latest[pkg]}" }
    if (apply) path.writeText(replaceCiPins(text, latest))
    return lines
}

// --- gradle wrapper ---------------------------------------------------------

internal fun latestGradle(): String =
    uvStringField(VersionFetchers.fetchJson("https://services.gradle.org/versions/current"), "version")

internal fun gradleVersionOf(text: String): String =
    Regex("gradle-([0-9][^/]*)-bin\\.zip").find(text)?.groupValues?.get(1)
        ?: error("no Gradle distribution URL found")

internal fun replaceGradleVersion(text: String, version: String): String =
    Regex("gradle-[0-9][^/]*-bin\\.zip").replaceFirst(text, "gradle-$version-bin.zip")

internal fun replaceGradleSha(text: String, sha256: String): String =
    Regex("(?m)^distributionSha256sum=.*$").replace(text, "distributionSha256sum=$sha256")

internal fun gradleSha256(version: String): String =
    VersionFetchers.fetchText("https://services.gradle.org/distributions/gradle-$version-bin.zip.sha256").trim()

internal fun bumpGradleWrapper(root: java.io.File, apply: Boolean): List<String> {
    val path = java.io.File(root, UV_GRADLE_PROPERTIES)
    val text = path.readText()
    val current = gradleVersionOf(text)
    val latest = latestGradle()
    val lines = listOf("gradle-wrapper: $current -> $latest")
    if (apply && latest != current) {
        var updated = replaceGradleVersion(text, latest)
        if ("distributionSha256sum=" in updated) updated = replaceGradleSha(updated, gradleSha256(latest))
        path.writeText(updated)
    }
    return lines
}

// --- typescript -------------------------------------------------------------

internal fun latestTypescript(): String =
    uvStringField(VersionFetchers.fetchJson("https://registry.npmjs.org/typescript/latest"), "version")

/** Root and app package.json files, generated trees excluded. */
internal fun typescriptPackageFiles(root: java.io.File): List<java.io.File> {
    val files = mutableListOf<java.io.File>()
    val seen = mutableSetOf<String>()
    val candidates = mutableListOf(java.io.File(root, "package.json"))
    val appsDir = java.io.File(root, "apps")
    if (appsDir.isDirectory) {
        candidates.addAll(
            appsDir.walkTopDown().filter { it.isFile && it.name == "package.json" }.sortedBy { it.path },
        )
    }
    for (path in candidates) {
        val parts = path.relativeTo(root.canonicalFile).path.split(java.io.File.separatorChar)
        if ("node_modules" in parts || !path.isFile) continue
        if (!seen.add(path.canonicalPath)) continue
        files.add(path)
    }
    return files
}

/** The declared typescript specifier, or "" when undeclared. */
internal fun typescriptSpec(text: String): String =
    Regex("\"typescript\"\\s*:\\s*\"([^\"]+)\"").find(text)?.groupValues?.get(1) ?: ""

/** Rewrite every typescript specifier, keeping its prefix style. Returns (text, count). */
internal fun rewriteTypescript(text: String, version: String): Pair<String, Int> {
    var count = 0
    val pattern = Regex("(\"typescript\"\\s*:\\s*\")([~^>=<]*)([^\"]+)(\")")
    val replaced = pattern.replace(text) { match ->
        count++
        match.groupValues[1] + match.groupValues[2] + version + match.groupValues[4]
    }
    return replaced to count
}

internal fun bumpTypescript(root: java.io.File, apply: Boolean, files: List<java.io.File>? = null): List<String> {
    val latest = latestTypescript()
    val lines = mutableListOf<String>()
    for (path in files ?: typescriptPackageFiles(root)) {
        val text = path.readText()
        val (updated, count) = rewriteTypescript(text, latest)
        if (count == 0) continue
        val rel = path.relativeTo(root).invariantSeparatorsPath
        lines.add("typescript $rel: ${typescriptSpec(text)} -> $latest")
        if (apply) path.writeText(updated)
    }
    return if (lines.isEmpty()) listOf("typescript: not pinned (latest $latest)") else lines
}

// --- ci tools (node/java/python) --------------------------------------------

internal fun latestNodeLtsMajor(): String {
    val items =
        groovy.json.JsonSlurper().parseText(VersionFetchers.fetchText("https://nodejs.org/dist/index.json")) as? List<*>
            ?: error("node index: expected list")
    for (item in items) {
        val obj = item as? Map<*, *> ?: continue
        if (obj["lts"] != null && obj["lts"] != false) {
            val version = obj["version"] as? String ?: continue
            Regex("v(\\d+)").find(version)?.let { return it.groupValues[1] }
        }
    }
    error("no LTS node version found")
}

internal fun latestPythonVersion(): String {
    val items = VersionFetchers.fetchJsonList("https://api.github.com/repos/python/cpython/tags?per_page=50")
    var best: Pair<Int, Int>? = null
    for (item in items) {
        val obj = item as? Map<*, *> ?: continue
        val name = obj["name"] as? String ?: continue
        val match = Regex("^v(\\d+)\\.(\\d+)\\.(\\d+)$").find(name) ?: continue
        val major = match.groupValues[1].toInt()
        val minor = match.groupValues[2].toInt()
        if (major < 3) continue
        val candidate = major to minor
        val current = best
        if (current == null || candidate.first > current.first ||
            (candidate.first == current.first && candidate.second > current.second)
        ) {
            best = candidate
        }
    }
    val found = best ?: error("no stable python tag found")
    return "${found.first}.${found.second}"
}

internal fun latestJavaTemurin(): String {
    val data = VersionFetchers.fetchJson("https://api.adoptium.net/v3/info/available_releases")
    when (val recent = data["most_recent_feature_release"]) {
        is Number -> return recent.toInt().toString()
    }
    val available = data["available_releases"] as? List<*> ?: error("could not determine latest temurin release")
    val nums = available.mapNotNull { (it as? Number)?.toInt() }
    return nums.maxOrNull()?.toString() ?: error("could not determine latest temurin release")
}

internal fun bumpCiTools(root: java.io.File, apply: Boolean): List<String> {
    val path = java.io.File(root, UV_CI_WORKFLOW)
    val text = path.readText()
    var updated = text
    val lines = mutableListOf<String>()

    // Node: bare or quoted major. Python: quoted major.minor. Java: quoted feature.
    fun bumpQuoted(label: String, head: String, latest: () -> String) {
        val pattern = Regex("(" + Regex.escape(head) + "\\s*\")([^\"]+)(\")")
        val match = pattern.find(updated) ?: return
        try {
            val newValue = latest()
            lines.add("ci $label: ${match.groupValues[2]} -> $newValue")
            if (apply && match.groupValues[2] != newValue) {
                updated = pattern.replaceFirst(updated, "\${1}$newValue\${3}")
            }
        } catch (error: Exception) {
            lines.add("ci $label: ${match.groupValues[2]} -> (error: ${error.message})")
        }
    }
    // Node handled inline because its value may be bare.
    val nodePattern = Regex("(node-version:\\s*\"?)(\\d+)(\")?")
    val nodeMatch = nodePattern.find(updated)
    if (nodeMatch != null) {
        try {
            val latest = latestNodeLtsMajor()
            val current = nodeMatch.groupValues[2]
            lines.add("ci node-version: $current -> $latest")
            if (apply && current != latest) {
                updated = nodePattern.replaceFirst(updated, "\${1}$latest\${3}")
            }
        } catch (error: Exception) {
            lines.add("ci node-version: ${nodeMatch.groupValues[2]} -> (error: ${error.message})")
        }
    }
    bumpQuoted("python-version", "python-version:", { latestPythonVersion() })
    bumpQuoted("java-version", "java-version:", { latestJavaTemurin() })
    if (apply && updated != text) path.writeText(updated)
    return lines
}

internal fun wantsUvScope(projects: Set<String>?, name: String): Boolean = projects == null || name in projects

/** Run one update type; mirrors _run_type dispatch. */
internal fun runUvType(root: java.io.File, projects: Set<String>?, kind: String, apply: Boolean): List<String> {
    val globalTypes = mapOf<String, () -> List<String>>(
        "python" to { bumpPythonPins(root, apply) },
        "gradle-wrapper" to { bumpGradleWrapper(root, apply) },
        "actions" to { bumpActions(root, apply) },
        "ci" to { bumpCiTools(root, apply) },
    )
    globalTypes[kind]?.let { run ->
        return if (wantsUvScope(projects, "root")) run() else listOf("$kind: skipped (global; select 'root')")
    }
    if (kind == "docker") return applyDocker(root, projects, apply)
    if (kind == "gradle") {
        if (projects == setOf("root")) return listOf("gradle: select an app project (or omit -Pproject)")
        return bumpGradleDeps(root, apply, projects)
    }
    val files = projectPackageFiles(root, projects)
    if (files.isEmpty()) return listOf("$kind: no matching package.json files")
    return if (kind == "typescript") bumpTypescript(root, apply, files) else bumpNpm(root, apply, files)
}

/** Gradle entry point for the updateVersions task. */
fun Project.runUpdateVersions(): Int {
    fun flag(name: String): Boolean = findProperty(name) != null
    fun csv(name: String): List<String>? {
        val raw = findProperty(name) as? String ?: return null
        return raw.split(",").map { it.trim() }.filter { it.isNotEmpty() }
    }
    val types = selectedTypes(csv("type"))
    val projects = selectedProjects(rootDir, csv("project"))
    val applyAll = flag("applyAll")
    val apply = flag("apply")
    val flags = mapOf(
        "python" to (apply || applyAll),
        "gradle-wrapper" to (apply || applyAll),
        "typescript" to (flag("applyTypescript") || applyAll),
        "actions" to (flag("applyActions") || applyAll),
        "docker" to (flag("applyDocker") || applyAll),
        "npm" to (flag("applyNpm") || applyAll),
        "ci" to (flag("applyCi") || applyAll),
        "gradle" to (flag("applyGradle") || applyAll),
    )
    val lines = mutableListOf<String>()
    for (kind in types) {
        lines.addAll(runUvType(rootDir, projects, kind, flags.getValue(kind)))
    }
    println(lines.joinToString("\n"))
    if (types.any { flags.getValue(it) }) {
        println("\nApplied. Verify with: ./gradlew verify -Pchanged")
    } else {
        println("\nDry run. Re-run with -Papply / -Papply<Type> to write.")
    }
    return 0
}
