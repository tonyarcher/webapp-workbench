package workbench

/*
 * Pre-push gate logic: pushed-range parsing, changed-workspace fan-out, and
 * per-tool test scoping. Ported from tools/pre_push.py (pure parts); step
 * execution lives in StepRunner.kt and the Gradle entry point in
 * PrePushTask.kt. Every function takes the repo root explicitly so tests run
 * against a synthetic tree.
 */

const val MAX_SCOPED_TEST_CLASSES = 100
private const val ZERO_SHA = "0000000000000000000000000000000000000000"

/** Drop the scoped class list past the command-line cap (full suite runs instead). */
internal fun capScopedClasses(classes: List<String>, cap: Int = MAX_SCOPED_TEST_CLASSES): List<String> =
    if (classes.size <= cap) classes else emptyList()

/** (local_sha, remote_sha) pairs from the hook's ref lines, if any. */
internal fun parseRefLines(lines: List<String>): List<Pair<String, String>> = lines.mapNotNull { line ->
    val parts = line.split(Regex("\\s+")).filter { it.isNotEmpty() }
    if (parts.size == 4) parts[1] to parts[3] else null
}

/** (base, tip) pairs this push carries, given a merge-base probe. */
internal fun pushRangesFrom(
    pairs: List<Pair<String, String>>,
    mergeBase: (String, String) -> String?,
): List<Pair<String, String>> {
    val ranges = mutableListOf<Pair<String, String>>()
    for ((local, remote) in pairs) {
        if (local == ZERO_SHA) continue
        if (remote == ZERO_SHA) {
            var base: String? = null
            for (candidate in listOf("origin/develop", "origin/main", "origin/master")) {
                base = mergeBase(local, candidate)
                if (base != null) break
            }
            if (base != null) ranges.add(base to local)
        } else {
            ranges.add(remote to local)
        }
    }
    return ranges
}

private fun gitTextOrNull(root: java.io.File, args: List<String>): String? {
    val result = runCapture(root, listOf("git") + args)
    if (result.code != 0) return null
    return result.stdout.trim().ifEmpty { null } ?: result.stderr.trim().ifEmpty { null }
}

internal fun gitMergeBase(root: java.io.File, a: String, b: String): String? =
    gitTextOrNull(root, listOf("merge-base", a, b))?.trim()?.ifEmpty { null }

private fun collectGitNames(root: java.io.File, args: List<String>, into: MutableSet<String>) {
    // These git calls are not -z: output is whitespace-separated (as the Python split()).
    try {
        val process = ProcessBuilder(listOf("git") + args).directory(root).redirectErrorStream(false).start()
        val out = process.inputStream.readBytes().decodeToString()
        if (process.waitFor() == 0) {
            out.split(Regex("\\s+")).filter { it.isNotEmpty() }.forEach { into.add(it) }
        }
    } catch (_: Exception) {
        // A failed git probe contributes no names, as in the Python version.
    }
}

/** Files the push carries, falling back to working-tree files. */
internal fun prePushChangedFiles(root: java.io.File, ranges: List<Pair<String, String>>): List<String> {
    val names = sortedSetOf<String>()
    for ((base, tip) in ranges) {
        collectGitNames(root, listOf("diff", "--name-only", "$base..$tip", "--"), names)
    }
    if (ranges.isEmpty()) {
        collectGitNames(root, listOf("diff", "--name-only", "--"), names)
        collectGitNames(root, listOf("diff", "--name-only", "--cached", "--"), names)
        collectGitNames(root, listOf("ls-files", "--others", "--exclude-standard"), names)
    }
    return names.toList()
}

/** (npm name, dir) of the nearest ancestor holding a package.json, if any. */
internal fun workspaceOf(root: java.io.File, path: String): Pair<String, java.io.File>? {
    val rootCanonical = canonicalOrNormalized(root)
    var candidate: java.io.File? = canonicalOrNormalized(java.io.File(rootCanonical, path)).parentFile
    while (candidate != null && canonicalOrNormalized(candidate) != rootCanonical &&
        canonicalOrNormalized(candidate).toPath().startsWith(rootCanonical.toPath())
    ) {
        val manifest = java.io.File(candidate, "package.json")
        if (manifest.isFile) {
            val name = try {
                packageJson(manifest)?.get("name") as? String
            } catch (_: Exception) {
                null
            }
            return (if (!name.isNullOrEmpty()) name else candidate.name) to candidate
        }
        candidate = candidate.parentFile
    }
    return null
}

/** Every npm workspace under apps/, with its direct workspace dependencies. */
internal fun allWorkspaces(root: java.io.File): Map<String, Pair<java.io.File, Set<String>>> {
    val appsDir = java.io.File(root, "apps")
    if (!appsDir.isDirectory) return emptyMap()
    val found = LinkedHashMap<String, Pair<java.io.File, Set<String>>>()
    val manifests = appsDir.walkTopDown()
        .onEnter { entry ->
            entry == appsDir || !entry.isDirectory ||
                entry.name !in setOf("node_modules", "build", "dist")
        }
        .filter { it.isFile && it.name == "package.json" }
        .sortedBy { it.path }
    for (manifest in manifests) {
        val relative = manifest.relativeTo(root.canonicalFile)
        val parts = relative.path.split(java.io.File.separatorChar)
        if (parts.any { it in setOf("node_modules", "dist", "build") }) continue
        val data = try {
            packageJson(manifest)
        } catch (_: Exception) {
            null
        } ?: continue
        val name = data["name"] as? String ?: continue
        if (name.isEmpty()) continue
        val deps = mutableSetOf<String>()
        for (field in listOf("dependencies", "devDependencies", "peerDependencies")) {
            val values = data[field] as? Map<*, *> ?: continue
            values.keys.filterIsInstance<String>().forEach { deps.add(it) }
        }
        found[name] = manifest.parentFile to deps
    }
    return found
}

/** True when root manifest fields that affect every workspace differ. */
internal fun manifestFieldsChanged(old: Map<*, *>, new: Map<*, *>): Boolean =
    listOf("dependencies", "devDependencies", "scripts", "workspaces")
        .any { old[it] != new[it] }

private fun manifestMapAt(root: java.io.File, ref: String, show: (java.io.File, String) -> String?): Map<*, *>? {
    val out = show(root, ref) ?: return null
    val parsed = try {
        groovy.json.JsonSlurper().parseText(out)
    } catch (_: Exception) {
        return null
    }
    return parsed as? Map<*, *>
}

/**
 * Whether the pushed range changes root manifest deps/scripts/workspaces.
 * Falls back to seeding everything when a base manifest cannot be read.
 */
internal fun rootManifestAffectsAll(
    root: java.io.File,
    ranges: List<Pair<String, String>>,
    show: (java.io.File, String) -> String? = { dir, ref -> gitTextOrNull(dir, listOf("show", "$ref:package.json")) },
): Boolean {
    val current = try {
        packageJson(java.io.File(root, "package.json"))
    } catch (_: Exception) {
        null
    } ?: return true
    val bases = ranges.map { it.first }.ifEmpty { listOf("HEAD") }
    for (base in bases) {
        val shown = manifestMapAt(root, base, show)
        if (shown == null || manifestFieldsChanged(shown, current)) return true
    }
    return false
}

/** Changed workspaces plus every workspace that depends on them. */
internal fun affectedWorkspaces(
    root: java.io.File,
    changedNames: List<String>,
    rootManifestChanged: Boolean = false,
): Map<String, java.io.File> {
    val catalog = allWorkspaces(root)
    return affectedWorkspacesIn(catalog, changedNames, rootManifestChanged) { path ->
        workspaceOf(root, path)
    }
}

internal fun affectedWorkspacesIn(
    catalog: Map<String, Pair<java.io.File, Set<String>>>,
    changedNames: List<String>,
    rootManifestChanged: Boolean,
    finder: (String) -> Pair<String, java.io.File>?,
): Map<String, java.io.File> {
    val seeds = mutableSetOf<String>()
    for (name in changedNames) {
        finder(name)?.let { seeds.add(it.first) }
    }
    if (rootManifestChanged) seeds.addAll(catalog.keys)
    val result = LinkedHashMap<String, java.io.File>()
    val queue = seeds.toMutableList()
    queue.sort()
    var head = 0
    while (head < queue.size) {
        val name = queue[head++]
        if (name in result) continue
        val entry = catalog[name] ?: continue
        result[name] = entry.first
        for ((candidate, candidateEntry) in catalog.entries) {
            if (name in candidateEntry.second && candidate !in result) queue.add(candidate)
        }
    }
    return result
}

/** Workspace names with dependencies before the workspaces that consume them. */
internal fun orderedWorkspaces(
    catalog: Map<String, Pair<java.io.File, Set<String>>>,
    names: Set<String>,
): List<String> {
    val ordered = mutableListOf<String>()
    val visiting = mutableSetOf<String>()
    val visited = mutableSetOf<String>()
    fun visit(name: String) {
        if (name in visited || name in visiting) return
        visiting.add(name)
        val deps = catalog[name]?.second ?: emptySet()
        for (dep in deps.sorted()) {
            if (dep in names) visit(dep)
        }
        visiting.remove(name)
        visited.add(name)
        ordered.add(name)
    }
    for (name in names.sorted()) visit(name)
    return ordered
}

internal fun buildInputsChanged(files: List<String>): Boolean {
    val roots = setOf("build.gradle.kts", "settings.gradle.kts", "gradlew", "gradlew.bat")
    return files.any { it in roots || it.startsWith("buildSrc/") || it.startsWith("gradle/") }
}

private fun catalogApiJars(root: java.io.File): Map<String, String> {
    val catalog = try {
        packageJson(java.io.File(root, "apps.json"))
    } catch (_: Exception) {
        null
    } ?: return emptyMap()
    val jars = catalog["apiJars"] as? Map<*, *> ?: return emptyMap()
    return jars.entries.mapNotNull { (service, jar) ->
        if (service is String && jar is String) service to jar else null
    }.toMap()
}

/** Gradle module names whose apps/<app>/api tree changed. */
internal fun apiServicesForFiles(root: java.io.File, files: List<String>): List<String> {
    val services = mutableSetOf<String>()
    for ((service, jar) in catalogApiJars(root)) {
        val prefix = jar.substringBefore("/build/") + "/"
        if (files.any { it.startsWith(prefix) }) services.add(service)
    }
    return services.sorted()
}

/**
 * Test classes covering the changed Kotlin files of one API service.
 * Changed test files contribute their own class; changed main files contribute
 * every test class whose source references the changed class name.
 */
internal fun kotlinTestClasses(root: java.io.File, files: List<String>, service: String): List<String> {
    val jar = catalogApiJars(root)[service] ?: return emptyList()
    val prefix = jar.substringBefore("/build/") + "/"
    val classes = mutableSetOf<String>()
    val stems = mutableSetOf<String>()
    for (name in files) {
        if (!name.startsWith(prefix) || !name.endsWith(".kt")) continue
        val testMarker = "/src/test/kotlin/"
        val mainMarker = "/src/main/kotlin/"
        val testIndex = ("/$name").indexOf(testMarker)
        val mainIndex = ("/$name").indexOf(mainMarker)
        if (testIndex >= 0 && ("/$name").substring(testIndex + testMarker.length).isNotEmpty()) {
            val rel = ("/$name").substring(testIndex + testMarker.length)
            classes.add(rel.removeSuffix(".kt").replace("/", "."))
        } else if (mainIndex >= 0) {
            stems.add(java.io.File(name).nameWithoutExtension)
        }
    }
    if (stems.isNotEmpty()) {
        val testRoot = java.io.File(root, prefix + "src/test")
        if (testRoot.isDirectory) {
            testRoot.walkTopDown().filter { it.isFile && it.name.endsWith(".kt") }.forEach { testFile ->
                val text = try {
                    testFile.readText()
                } catch (_: Exception) {
                    return@forEach
                }
                val hit = stems.any { stem -> Regex("\\b" + Regex.escape(stem) + "\\b").containsMatchIn(text) }
                if (hit) {
                    val rel = testFile.relativeTo(java.io.File(root, prefix + "src/test/kotlin"))
                    classes.add(rel.invariantSeparatorsPath.removeSuffix(".kt").replace("/", "."))
                }
            }
        }
    }
    return classes.sorted()
}

internal fun workspaceHasScript(dir: java.io.File, script: String): Boolean {
    val data = try {
        packageJson(java.io.File(dir, "package.json"))
    } catch (_: Exception) {
        null
    } ?: return false
    val scripts = data["scripts"] as? Map<*, *> ?: return false
    return scripts[script] is String
}
