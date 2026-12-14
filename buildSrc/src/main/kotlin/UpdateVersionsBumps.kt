package workbench

/*
 * Docker/npm/actions/project helpers for updateVersions, ported from
 * tools/update_versions_bumps.py. Fetchers go through VersionFetchers so
 * tests substitute fakes instead of touching the network.
 */

internal fun loadApps(root: java.io.File): List<Map<*, *>> {
    val data = packageJson(java.io.File(root, "apps.json")) ?: error("apps.json: expected a list")
    val apps = data["apps"] as? List<*> ?: error("apps.json.apps: expected a list")
    return apps.filterIsInstance<Map<*, *>>()
}

internal fun uvAppIds(root: java.io.File): List<String> = loadApps(root).mapNotNull { it["id"]?.toString() } + "root"

/** Map npm workspace package name to its package.json path. */
internal fun workspacePackageJsons(root: java.io.File): Map<String, java.io.File> {
    val result = LinkedHashMap<String, java.io.File>()
    for (path in typescriptPackageFiles(root)) {
        val data = try {
            packageJson(path)
        } catch (_: Exception) {
            null
        } ?: continue
        val name = data["name"] as? String ?: continue
        if (name.isNotEmpty()) result[name] = path
    }
    return result
}

internal fun appDirHints(appId: String): List<String> {
    val hints = mutableListOf("apps/$appId")
    if (appId.endsWith("-api")) hints.add("apps/" + appId.removeSuffix("-api") + "/api")
    if (appId == "user-web") hints.add("apps/user/app")
    return hints
}

/** Package.json files owned by the selected projects (or all). */
internal fun projectPackageFiles(root: java.io.File, projects: Set<String>?): List<java.io.File> {
    if (projects == null) return typescriptPackageFiles(root)
    val byName = workspacePackageJsons(root)
    val wanted = mutableListOf<java.io.File>()
    val seen = mutableSetOf<String>()
    fun add(path: java.io.File) {
        if (path.isFile && seen.add(path.canonicalPath)) wanted.add(path)
    }
    if ("root" in projects) add(java.io.File(root, "package.json"))
    for (app in loadApps(root)) {
        val appId = app["id"]?.toString() ?: continue
        if (appId !in projects) continue
        val workspaces = app["workspaces"] as? List<*>
        workspaces?.forEach { ws ->
            val path = byName[ws.toString()]
            if (path != null) add(path)
        }
        for (hint in appDirHints(appId)) {
            val hintDir = java.io.File(root, hint)
            if (!hintDir.isDirectory) continue
            hintDir.walkTopDown()
                .filter { it.isFile && it.name == "package.json" }
                .sortedBy { it.path }
                .forEach { path ->
                    val parts = path.relativeTo(root).path.split(java.io.File.separatorChar)
                    if ("node_modules" !in parts) add(path)
                }
        }
    }
    return wanted
}

/** Dockerfiles owned by selected projects (or all). */
internal fun projectDockerfiles(root: java.io.File, projects: Set<String>?): List<java.io.File> {
    val deployDir = java.io.File(root, "deploy")
    if (!deployDir.isDirectory) return emptyList()
    val allFiles = deployDir.listFiles()
        ?.flatMap { serviceDir ->
            if (!serviceDir.isDirectory) {
                emptyList()
            } else {
                serviceDir.listFiles()?.filter { it.isFile && it.name.startsWith("Dockerfile") } ?: emptyList()
            }
        }
        ?.sortedBy { it.path }
        ?: emptyList()
    if (projects == null) return allFiles
    val serviceOwner = mutableMapOf<String, String>()
    for (app in loadApps(root)) {
        val appId = app["id"]?.toString() ?: continue
        val services = app["services"] as? List<*> ?: continue
        services.forEach { svc -> serviceOwner[svc.toString()] = appId }
    }
    return allFiles.filter { path ->
        val owner = serviceOwner[path.parentFile.name] ?: "root"
        owner in projects
    }
}

internal fun projectComposePath(root: java.io.File, projects: Set<String>?): java.io.File? =
    if (projects == null || "root" in projects || projects.isNotEmpty()) {
        java.io.File(root, "deploy/docker-compose.yml")
    } else {
        null
    }

/** Validate and normalize type selections; unknown types fail the task. */
internal fun selectedTypes(requested: List<String>?): List<String> {
    if (requested.isNullOrEmpty()) return UV_ALL_TYPES
    val raw = requested.flatMap { item ->
        item.split(",").map { it.trim() }.filter { it.isNotEmpty() }
    }
    val unknown = raw.filter { it !in UV_ALL_TYPES }
    if (unknown.isNotEmpty()) {
        error("unknown type(s): " + unknown.joinToString(", ") + " (known: " + UV_ALL_TYPES.joinToString(", ") + ")")
    }
    return raw.distinct()
}

/** Validate --project selections. Null means all. */
internal fun selectedProjects(root: java.io.File, requested: List<String>?): Set<String>? {
    if (requested.isNullOrEmpty()) return null
    val raw = requested.flatMap { item ->
        item.split(",").map { it.trim() }.filter { it.isNotEmpty() }
    }
    val known = uvAppIds(root).toSet()
    val unknown = raw.filter { it !in known }
    if (unknown.isNotEmpty()) {
        error(
            "unknown project(s): " + unknown.joinToString(", ") + " (known: " + known.sorted().joinToString(", ") + ")",
        )
    }
    return raw.toSet()
}

internal fun dockerHubRepo(image: String): String {
    val name = image.substringBefore("@")
    return if ("/" !in name) "library/$name" else name
}

/** Split tag into (v-prefix, numeric parts, suffix). */
internal fun parseDockerTag(tag: String): Triple<String, List<Int>, String> {
    val match = Regex("^(v?)(\\d+(?:\\.\\d+)*)(.*)$").find(tag) ?: return Triple("", emptyList(), tag)
    val nums = match.groupValues[2].split(".").map { it.toInt() }
    return Triple(match.groupValues[1], nums, match.groupValues[3])
}

private fun versionKey(nums: List<Int>): List<Int> = nums + List(4 - minOf(nums.size, 4)) { 0 }

private fun compareVersionKeys(a: List<Int>, b: List<Int>): Int {
    for (i in 0 until minOf(a.size, b.size)) {
        if (a[i] != b[i]) return a[i].compareTo(b[i])
    }
    return a.size.compareTo(b.size)
}

/** Latest Docker Hub tag with same shape/suffix, same major, same nginx lane. */
internal fun latestDockerTag(image: String, tag: String): String {
    val (prefix, nums, suffix) = parseDockerTag(tag)
    if (nums.isEmpty()) return tag
    val repo = dockerHubRepo(image)
    var best = tag
    var bestNums = nums
    var url: String? = "https://hub.docker.com/v2/repositories/$repo/tags?page_size=100&ordering=last_updated"
    var pages = 0
    while (url != null && pages < 5) {
        pages++
        val data = try {
            VersionFetchers.fetchJson(url)
        } catch (_: Exception) {
            break
        }
        val results = data["results"] as? List<*> ?: break
        for (item in results) {
            val obj = item as? Map<*, *> ?: continue
            val name = obj["name"] as? String ?: continue
            val (p, n, s) = parseDockerTag(name)
            if (p != prefix || s != suffix || n.size != nums.size) continue
            if (n[0] != nums[0]) continue
            val isNginxLane = nums.size >= 2 && nums[0] == 1
            if (isNginxLane && (n[1] % 2) != (nums[1] % 2)) continue
            val residue = s.replace("alpine", "").replace("jre", "").replace("jdk", "")
                .replace("slim", "").replace("windowsservercore", "").replace("ltsc2022", "")
                .replace("-", "").replace(".", "")
            if (residue.any { it.isLetter() }) continue
            if (compareVersionKeys(versionKey(n), versionKey(bestNums)) > 0) {
                bestNums = n
                best = name
            }
        }
        val nextUrl = data["next"] as? String
        url = if (!nextUrl.isNullOrEmpty()) nextUrl else null
    }
    return best
}

/** (full match, image, tag) for image refs in Dockerfile/compose text. */
internal fun imageRefsInText(text: String): List<Triple<String, String, String>> {
    val refs = mutableListOf<Triple<String, String, String>>()
    for (match in Regex("(?m)^(FROM\\s+)(\\S+)").findAll(text)) {
        val imageRef = match.groupValues[2]
        if (":" !in imageRef || imageRef.startsWith("$")) continue
        val image = imageRef.substringBeforeLast(":")
        val tag = imageRef.substringAfterLast(":")
        if (tag == "latest" || "$" in tag || "{" in tag) continue
        refs.add(Triple(imageRef, image, tag))
    }
    for (match in Regex("(?m)^(\\s*image:\\s*)(\\S+)").findAll(text)) {
        val imageRef = match.groupValues[2].trim().trim('"').trim('\'')
        if (":" !in imageRef || "$" in imageRef || "{" in imageRef) continue
        refs.add(Triple(imageRef, imageRef.substringBeforeLast(":"), imageRef.substringAfterLast(":")))
    }
    return refs
}

/** Replace an exact image:tag reference. */
internal fun replaceImageTag(text: String, image: String, old: String, new: String): String {
    if (old == new) return text
    val pattern = Regex("(?<![A-Za-z0-9_.-])" + Regex.escape(image) + ":" + Regex.escape(old) + "(?![A-Za-z0-9_.-])")
    return pattern.replace(text) { "$image:$new" }
}

/** Report (and optionally write) latest Docker image tags. */
internal fun bumpDocker(
    root: java.io.File,
    apply: Boolean,
    files: List<java.io.File>? = null,
    includeCompose: Boolean = true,
): List<String> {
    val targets = mutableListOf<java.io.File>()
    targets.addAll(files ?: projectDockerfiles(root, null))
    val compose = java.io.File(root, "deploy/docker-compose.yml")
    if (includeCompose && compose.isFile && compose !in targets) targets.add(compose)
    val uniq = targets.distinctBy { it.canonicalPath }
    val cache = mutableMapOf<Pair<String, String>, String>()
    val lines = mutableListOf<String>()
    for (path in uniq) {
        val text = path.readText()
        var updated = text
        val seenRefs = mutableSetOf<Pair<String, String>>()
        for ((_, image, tag) in imageRefsInText(text)) {
            val key = image to tag
            if (!seenRefs.add(key)) continue
            val latest = cache.getOrPut(key) { latestDockerTag(image, tag) }
            val rel = path.relativeTo(root).invariantSeparatorsPath
            lines.add("docker $rel: $image:$tag -> $image:$latest")
            if (apply && latest != tag) updated = replaceImageTag(updated, image, tag, latest)
        }
        if (apply && updated != text) path.writeText(updated)
    }
    return lines
}

/** Latest version of an npm package. */
internal fun latestNpm(packageName: String): String {
    val encoded = packageName.replace("/", "%2f")
    return uvStringField(VersionFetchers.fetchJson("https://registry.npmjs.org/$encoded/latest"), "version")
}

internal fun npmSpecPrefix(spec: String): String = Regex("^([~^>=<]*)").find(spec)?.groupValues?.get(1) ?: ""

/** Report (and optionally write) latest npm dep/devDep versions. */
internal fun bumpNpm(root: java.io.File, apply: Boolean, files: List<java.io.File>? = null): List<String> {
    val targets = files ?: typescriptPackageFiles(root)
    val cache = mutableMapOf<String, String>()
    val lines = mutableListOf<String>()
    for (path in targets) {
        val text = path.readText()
        val data = try {
            packageJson(path)
        } catch (_: Exception) {
            null
        } ?: continue
        var updated = text
        val rel = path.relativeTo(root).invariantSeparatorsPath
        for (section in listOf("dependencies", "devDependencies", "peerDependencies")) {
            val deps = data[section] as? Map<*, *> ?: continue
            for ((nameValue, specValue) in deps) {
                val name = nameValue as? String ?: continue
                val spec = specValue as? String ?: continue
                if (spec.startsWith("workspace:") || spec.startsWith("file:") || spec.startsWith("link:") ||
                    spec.startsWith("git+") || spec.startsWith("http:") || spec.startsWith("https:")
                ) {
                    continue
                }
                val latest = cache[name] ?: try {
                    latestNpm(name).also { cache[name] = it }
                } catch (error: Exception) {
                    lines.add("npm $rel: $name $spec -> (error: ${error.message})")
                    continue
                }
                val newSpec = npmSpecPrefix(spec) + latest
                if (spec != newSpec) {
                    lines.add("npm $rel: $name $spec -> $newSpec")
                    if (apply) {
                        val oldText = "\"$name\": \"$spec\""
                        val newText = "\"$name\": \"$newSpec\""
                        if (oldText in updated) updated = updated.replaceFirst(oldText, newText)
                    }
                }
            }
        }
        if (apply && updated != text) path.writeText(updated)
    }
    if (lines.isEmpty()) lines.add("npm: all dependencies up to date")
    return lines
}

/** Latest major version of a GitHub Action, from its newest release tag. */
internal fun latestActionMajor(repo: String): Int {
    val apiRepo = repo.split("/").take(2).joinToString("/")
    val url = "https://api.github.com/repos/$apiRepo/releases/latest"
    val tag = uvStringField(VersionFetchers.fetchJson(url), "tag_name")
    val match = Regex("v(\\d+)").find(tag) ?: error("unparsable release tag for $repo: '$tag'")
    return match.groupValues[1].toInt()
}

/** Unique (repo, major) pairs from uses: lines, first-seen order. */
internal fun actionRefs(text: String): List<Pair<String, Int>> {
    val seen = LinkedHashMap<String, Int>()
    val pattern = Regex("uses:\\s*([A-Za-z0-9_.-]+(?:/[A-Za-z0-9_.-]+)+)@v(\\d+)")
    for (match in pattern.findAll(text)) {
        seen.putIfAbsent(match.groupValues[1], match.groupValues[2].toInt())
    }
    return seen.entries.map { it.key to it.value }
}

/** Rewrite uses: refs to the given majors. */
internal fun replaceActionRefs(text: String, majors: Map<String, Int>): String {
    var updated = text
    for ((repo, major) in majors) {
        val pattern = Regex("(uses:\\s*" + Regex.escape(repo) + ")@v\\d+")
        updated = pattern.replace(updated) { match -> match.groupValues[1] + "@v" + major }
    }
    return updated
}

/** Report (and optionally write) latest GitHub Actions majors in ci.yml. */
internal fun bumpActions(root: java.io.File, apply: Boolean): List<String> {
    val path = java.io.File(root, UV_CI_WORKFLOW)
    val text = path.readText()
    val refs = actionRefs(text)
    val majors = refs.associate { (repo, _) -> repo to latestActionMajor(repo) }
    val lines = refs.map { (repo, major) -> "actions $repo: v$major -> v${majors[repo]}" }
    if (apply) path.writeText(replaceActionRefs(text, majors))
    return lines
}
