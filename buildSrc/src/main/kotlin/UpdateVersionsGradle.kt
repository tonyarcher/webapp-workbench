package workbench

/*
 * Gradle version-bump helpers for updateVersions, ported from
 * tools/update_versions_gradle.py: plugin/dependency pins in
 * build.gradle.kts files and filtered compose image bumps.
 */

/** build.gradle.kts files for selected projects (or all API modules). */
internal fun gradleBuildFiles(root: java.io.File, projects: Set<String>?): List<java.io.File> {
    fun allBuildFiles(): List<java.io.File> {
        val appsDir = java.io.File(root, "apps")
        if (!appsDir.isDirectory) return emptyList()
        return appsDir.walkTopDown()
            .filter { it.isFile && it.name == "build.gradle.kts" }
            .sortedBy { it.path }
            .filter { path ->
                "node_modules" !in path.relativeTo(root).path.split(java.io.File.separatorChar)
            }
            .toList()
    }
    if (projects == null) return allBuildFiles()
    val wanted = mutableListOf<java.io.File>()
    val seen = mutableSetOf<String>()
    for (app in loadApps(root)) {
        val appId = app["id"]?.toString() ?: continue
        if (appId !in projects) continue
        for (hint in appDirHints(appId)) {
            val hintDir = java.io.File(root, hint)
            if (!hintDir.isDirectory) continue
            hintDir.walkTopDown()
                .filter { it.isFile && it.name == "build.gradle.kts" }
                .sortedBy { it.path }
                .forEach { path ->
                    val parts = path.relativeTo(root).path.split(java.io.File.separatorChar)
                    if ("node_modules" !in parts && seen.add(path.canonicalPath)) wanted.add(path)
                }
        }
    }
    if (wanted.isEmpty()) {
        for (path in allBuildFiles()) {
            if (!seen.add(path.canonicalPath)) continue
            val rel = path.relativeTo(root).invariantSeparatorsPath
            val matches = projects.any { pid -> rel.startsWith("apps/$pid") || "/$pid/" in "/$rel" }
            if (matches) wanted.add(path)
        }
    }
    return wanted
}

/** Latest version from Maven Central metadata. */
internal fun latestMaven(group: String, artifact: String): String {
    val path = group.replace(".", "/") + "/" + artifact
    val xml = VersionFetchers.fetchText("https://repo.maven.apache.org/maven2/$path/maven-metadata.xml")
    Regex("<release>([^<]+)</release>").find(xml)?.let { return it.groupValues[1] }
    Regex("<latest>([^<]+)</latest>").find(xml)?.let { return it.groupValues[1] }
    val versions = Regex("<version>([^<]+)</version>").findAll(xml).map { it.groupValues[1] }.toList()
    if (versions.isEmpty()) error("no versions for $group:$artifact")
    return versions.last()
}

/** Latest version for a Gradle plugin from the Plugin Portal. */
internal fun latestGradlePlugin(pluginId: String): String {
    val path = pluginId.replace(".", "/") + "/" + pluginId + ".gradle.plugin"
    val xml = VersionFetchers.fetchText("https://plugins.gradle.org/m2/$path/maven-metadata.xml")
    val versions = Regex("<version>([^<]+)</version>").findAll(xml).map { it.groupValues[1] }.toList()
    if (versions.isNotEmpty()) return versions.last()
    Regex("<release>([^<]+)</release>").find(xml)?.let { return it.groupValues[1] }
    error("no versions for plugin $pluginId")
}

internal fun isStableVersion(version: String): Boolean {
    val v = version.lowercase()
    return listOf("alpha", "beta", "rc", "m1", "m2", "m3", "snapshot", "-milestone").none { it in v }
}

/** Prefer stable latest unless current is already pre-release. */
internal fun pickLatestVersion(current: String, latest: String): String =
    if (isStableVersion(latest) || !isStableVersion(current)) latest else current

private fun gradleLatest(
    cache: MutableMap<String, String>,
    key: String,
    current: String,
    fetch: () -> String,
): String? {
    if (key !in cache) {
        val picked = try {
            pickLatestVersion(current, fetch())
        } catch (_: Exception) {
            return null
        }
        cache[key] = picked
    }
    return cache[key]
}

private fun bumpGradleText(
    text: String,
    rel: String,
    cache: MutableMap<String, String>,
    apply: Boolean,
): Pair<String, List<String>> {
    var updated = text
    val lines = mutableListOf<String>()
    val versionBumps = LinkedHashMap<String, String>()

    for (match in Regex("kotlin\\(\"([^\"]+)\"\\)\\s+version\\s+\"([^\"]+)\"").findAll(text)) {
        val name = match.groupValues[1]
        val current = match.groupValues[2]
        val latest = gradleLatest(cache, "kotlin:$name", current) {
            latestGradlePlugin("org.jetbrains.kotlin.$name")
        }
        if (latest == null) {
            lines.add("gradle $rel: kotlin($name) $current -> (error)")
            continue
        }
        lines.add("gradle $rel: kotlin($name) $current -> $latest")
        if (apply && latest != current) {
            updated =
                updated.replaceFirst("kotlin(\"$name\") version \"$current\"", "kotlin(\"$name\") version \"$latest\"")
        }
    }

    for (match in Regex("id\\(\"([^\"]+)\"\\)\\s+version\\s+\"([^\"]+)\"").findAll(text)) {
        val pluginId = match.groupValues[1]
        val current = match.groupValues[2]
        val latest = gradleLatest(cache, "plugin:$pluginId", current) { latestGradlePlugin(pluginId) }
        if (latest == null) {
            lines.add("gradle $rel: plugin $pluginId $current -> (error)")
            continue
        }
        lines.add("gradle $rel: plugin $pluginId $current -> $latest")
        if (apply && latest != current) {
            updated =
                updated.replaceFirst("id(\"$pluginId\") version \"$current\"", "id(\"$pluginId\") version \"$latest\"")
        }
    }

    for (match in Regex("\"([A-Za-z0-9_.-]+):([A-Za-z0-9_.-]+):([0-9][A-Za-z0-9_.-]*)\"").findAll(text)) {
        val group = match.groupValues[1]
        val artifact = match.groupValues[2]
        val current = match.groupValues[3]
        val latest = gradleLatest(cache, "dep:$group:$artifact", current) { latestMaven(group, artifact) }
        if (latest == null) {
            lines.add("gradle $rel: $group:$artifact $current -> (error)")
            continue
        }
        lines.add("gradle $rel: $group:$artifact $current -> $latest")
        if (latest != current) versionBumps[current] = latest
        if (apply && latest != current) {
            updated = updated.replace("\"$group:$artifact:$current\"", "\"$group:$artifact:$latest\"")
        }
    }

    for ((oldVersion, newVersion) in versionBumps) {
        if (apply && oldVersion != newVersion) {
            updated = updated.replace("useVersion(\"$oldVersion\")", "useVersion(\"$newVersion\")")
        }
    }
    return updated to lines
}

/** Report (and optionally write) latest Gradle plugin/dependency versions. */
internal fun bumpGradleDeps(root: java.io.File, apply: Boolean, projects: Set<String>? = null): List<String> {
    val files = gradleBuildFiles(root, projects)
    if (files.isEmpty()) return listOf("gradle: no matching build.gradle.kts files")
    val cache = mutableMapOf<String, String>()
    val lines = mutableListOf<String>()
    for (path in files) {
        val text = path.readText()
        val rel = path.relativeTo(root).invariantSeparatorsPath
        val (updated, fileLines) = bumpGradleText(text, rel, cache, apply)
        lines.addAll(fileLines)
        if (apply && updated != text) path.writeText(updated)
    }
    if (lines.isEmpty()) lines.add("gradle: no versioned plugins/dependencies found")
    return lines
}

internal fun serviceNamesForProjects(root: java.io.File, projects: Set<String>): Set<String> {
    val names = mutableSetOf<String>()
    for (app in loadApps(root)) {
        val appId = app["id"]?.toString() ?: continue
        if (appId !in projects) continue
        val services = app["services"] as? List<*> ?: continue
        services.forEach { names.add(it.toString()) }
    }
    return names
}

/** Map compose service name -> (image, tag) for services with image:. */
internal fun composeServiceImages(text: String): Map<String, Pair<String, String>> {
    val out = LinkedHashMap<String, Pair<String, String>>()
    var current: String? = null
    for (line in text.lineSequence()) {
        val header = Regex("^  ([A-Za-z0-9_.-]+):\\s*$").find(line)
        if (header != null) {
            current = header.groupValues[1]
            continue
        }
        val service = current ?: continue
        if (line.startsWith("    image:")) {
            val match = Regex("^\\s*image:\\s*(\\S+)\\s*$").find(line) ?: continue
            val ref = match.groupValues[1].trim('"').trim('\'')
            if (":" in ref && "$" !in ref && "{" !in ref) {
                out[service] = ref.substringBeforeLast(":") to ref.substringAfterLast(":")
            }
        }
    }
    return out
}

internal fun wantsComposeProject(root: java.io.File, projects: Set<String>?): Boolean =
    projects == null || "root" in projects

/** Bump compose image lines only for selected service names. */
internal fun bumpDockerComposeFiltered(root: java.io.File, apply: Boolean, serviceNames: Set<String>): List<String> {
    val compose = java.io.File(root, "deploy/docker-compose.yml")
    if (!compose.isFile || serviceNames.isEmpty()) return emptyList()
    val text = compose.readText()
    val linesOut = mutableListOf<String>()
    var updated = text
    val svcImages = composeServiceImages(text)
    for (svc in serviceNames.sorted()) {
        val (image, tag) = svcImages[svc] ?: continue
        val latest = latestDockerTag(image, tag)
        val rel = compose.relativeTo(root).invariantSeparatorsPath
        linesOut.add("docker $rel: $image:$tag -> $image:$latest")
        if (apply && latest != tag) {
            val oldLine = "    image: $image:$tag"
            val newLine = "    image: $image:$latest"
            if (oldLine in updated) {
                updated = updated.replaceFirst(oldLine, newLine)
            } else {
                updated = replaceImageTag(updated, image, tag, latest)
            }
        }
    }
    if (apply && updated != text) compose.writeText(updated)
    return linesOut
}

/** Docker bump dispatch honoring project selection (compose filtered when scoped). */
internal fun applyDocker(root: java.io.File, projects: Set<String>?, apply: Boolean): List<String> {
    val files = projectDockerfiles(root, projects)
    val includeCompose = wantsComposeProject(root, projects)
    if (projects != null && "root" !in projects) {
        val dockerLines = bumpDocker(root, apply, files, includeCompose = false).toMutableList()
        val compose = projectComposePath(root, projects)
        if (compose != null && compose.isFile) {
            val svcNames = serviceNamesForProjects(root, projects)
            dockerLines.addAll(bumpDockerComposeFiltered(root, apply, svcNames))
        }
        return dockerLines
    }
    return bumpDocker(root, apply, files, includeCompose = includeCompose)
}
