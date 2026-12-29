package workbench

/*
 * Repo-contract checks ported from the Python script tests: the apps.json
 * catalog contract and the lockfile native-binding guard. These read the
 * repo itself (same derivations as apps_test.py and lockfile_test.py) so the
 * JUnit ports assert against the real tree.
 */

/** Repo root: walk up from the working directory to the dir holding apps.json + .oxlintrc.json. */
internal fun findRepoRoot(): java.io.File {
    var dir: java.io.File? = java.io.File(System.getProperty("user.dir")).absoluteFile
    while (dir != null) {
        if (java.io.File(dir, "apps.json").isFile && java.io.File(dir, ".oxlintrc.json").isFile) return dir
        dir = dir.parentFile
    }
    error("repo root not found from ${System.getProperty("user.dir")}")
}

internal fun loadCatalogMap(root: java.io.File): Map<*, *> {
    val parsed = groovy.json.JsonSlurper().parse(java.io.File(root, "apps.json"))
    return parsed as? Map<*, *> ?: error("apps.json must contain a JSON object")
}

internal fun catalogAppEntries(catalog: Map<*, *>): List<Map<*, *>> {
    val apps = catalog["apps"] as? List<*> ?: error("apps.json.apps must be a non-empty list")
    require(apps.isNotEmpty()) { "apps.json.apps must be a non-empty list" }
    return apps.map { entry ->
        entry as? Map<*, *> ?: error("apps.json.apps entries must be objects")
    }
}

private val APP_ENTRY_KEYS: Set<String> = setOf(
    "id", "workspaces", "services", "basePath", "buildScript", "aliases", "containerless", "label", "gatewayPath",
)

/** Every apps.json contract violation, or empty when the catalog is clean. */
internal fun appsCatalogProblems(root: java.io.File): List<String> {
    val problems = mutableListOf<String>()
    val catalog = loadCatalogMap(root)
    for (key in listOf("composeFile", "dockerOnly", "apiJars", "nativeBinaries", "apps")) {
        if (key !in catalog) problems.add("apps.json missing top-level key $key")
    }
    val entries = catalogAppEntries(catalog)
    val nativeBinaries = catalog["nativeBinaries"] as? Map<*, *> ?: emptyMap<Any, Any>()
    val ids = entries.map { it["id"]?.toString() }
    if (ids.size != ids.toSet().size) problems.add("apps.json app ids are not unique: $ids")
    for (entry in entries) {
        val unknown = entry.keys.map { it.toString() }.toSet() - APP_ENTRY_KEYS
        if (unknown.isNotEmpty()) problems.add("${entry["id"]}: unknown keys $unknown")
        for (key in listOf("workspaces", "services")) {
            val values = entry[key] as? List<*> ?: run {
                problems.add("${entry["id"]}.$key must be a list")
                continue
            }
            if (key == "services" && values.isEmpty()) problems.add("${entry["id"]}.$key must be non-empty")
            if (values.any { it !is String }) problems.add("${entry["id"]}.$key entries must be strings")
            if (values.size != values.toSet().size) problems.add("${entry["id"]}.$key has duplicates")
        }
        val serviceNames = (entry["services"] as? List<*>)?.map { it.toString() } ?: emptyList()
        val workspacesList = entry["workspaces"] as? List<*>
        if (workspacesList != null && workspacesList.isEmpty() && !serviceNames.all { it in nativeBinaries }) {
            problems.add("${entry["id"]}.workspaces must not be empty unless every service is a native binary")
        }
        val aliases = entry["aliases"]
        if (aliases != null && aliases !is List<*>) problems.add("${entry["id"]}.aliases must be a list")
        for (key in listOf("basePath", "buildScript", "label")) {
            val value = entry[key]
            if (value != null && value !is String) problems.add("${entry["id"]}.$key must be a string")
        }
        val label = entry["label"] as? String
        if (!label.isNullOrEmpty() && entry["basePath"].toStringOrEmpty().isEmpty() &&
            entry["gatewayPath"].toStringOrEmpty().isEmpty()
        ) {
            problems.add("${entry["id"]}: label without basePath or gatewayPath")
        }
        val gatewayPath = entry["gatewayPath"] as? String
        if (!gatewayPath.isNullOrEmpty() && !(gatewayPath.startsWith("/") && gatewayPath.endsWith("/"))) {
            problems.add("${entry["id"]}: gatewayPath must start and end with /")
        }
        if (entry.containsKey("containerless") && entry["containerless"] !is Boolean) {
            problems.add("${entry["id"]}.containerless must be a boolean")
        }
        val base = entry["basePath"] as? String ?: ""
        if (base.isNotEmpty() && !(base.startsWith("/") && base.endsWith("/"))) {
            problems.add("${entry["id"]}: basePath must start and end with /")
        }
    }
    problems.addAll(containerlessComposeProblems(root, catalog, entries))
    problems.addAll(aliasProblems(catalog, entries))
    val allServices = entries.flatMap { entry -> (entry["services"] as? List<*>)?.map { it.toString() } ?: emptyList() }
    if (allServices.size != allServices.toSet().size) problems.add("apps.json services are not unique across apps")
    val jars = catalog["apiJars"] as? Map<*, *>
    for ((service, path) in nativeBinaries) {
        if (service.toString() !in allServices) problems.add("nativeBinaries service $service is not an app service")
        if (path !is String || path.isEmpty() || !path.startsWith("apps/") || !path.contains("/build/")) {
            problems.add("nativeBinaries[$service] must be a non-empty executable path")
        }
    }
    for ((service, _) in jars ?: emptyMap<Any, Any>()) {
        if (service.toString() in nativeBinaries) problems.add("service $service is in both apiJars and nativeBinaries")
    }
    if (jars == null || jars.isEmpty()) {
        problems.add("apps.json.apiJars must be a non-empty object")
    } else {
        for ((service, path) in jars) {
            if (service.toString() !in allServices) problems.add("apiJars service $service is not an app service")
            if (path !is String || path.isEmpty()) problems.add("apiJars[$service] must be a non-empty string")
        }
        problems.addAll(apiJarLayoutProblems(root, jars))
    }
    return problems
}

private fun Any?.toStringOrEmpty(): String = (this as? String) ?: ""

private fun containerlessComposeProblems(
    root: java.io.File,
    catalog: Map<*, *>,
    entries: List<Map<*, *>>,
): List<String> {
    val problems = mutableListOf<String>()
    val composeFile = catalog["composeFile"]?.toString() ?: return problems
    val compose = java.io.File(root, composeFile).readText()
    val defined = mutableSetOf<String>()
    var inServices = false
    for (line in compose.lineSequence()) {
        if (line == "services:") {
            inServices = true
            continue
        }
        if (inServices && line.isNotEmpty() && !line.startsWith(" ")) inServices = false
        if (inServices && line.startsWith("    ") && !line.startsWith("     ")) {
            val name = line.trim()
            if (name.endsWith(":")) defined.add(name.dropLast(1))
        }
    }
    if (defined.isEmpty()) problems.add("no compose services parsed; the scan is broken")
    for (entry in entries) {
        if (entry["containerless"] != true) continue
        val services = entry["services"] as? List<*> ?: continue
        for (service in services) {
            if (service.toString() in defined) {
                problems.add("${entry["id"]}: compose still defines $service but the app is containerless")
            }
        }
    }
    return problems
}

private fun aliasProblems(catalog: Map<*, *>, entries: List<Map<*, *>>): List<String> {
    val problems = mutableListOf<String>()
    val ids = entries.map { it["id"].toString() }.toSet()
    val dockerOnly = catalog["dockerOnly"] as? Map<*, *> ?: return problems
    val services = dockerOnly.values.map { it.toString() }.toSet()
    val seen = mutableMapOf<String, String>()
    for (entry in entries) {
        val aliases = entry["aliases"] as? List<*> ?: continue
        for (alias in aliases) {
            val name = alias.toString()
            if (name in ids) problems.add("alias $name collides with an app id")
            if (name in seen) problems.add("alias $name is declared twice")
            seen[name] = entry["id"].toString()
        }
    }
    for ((alias, service) in dockerOnly) {
        val name = alias.toString()
        if (name in ids) problems.add("dockerOnly alias $name collides with an app id")
        if (name in seen) problems.add("dockerOnly alias $name is declared twice")
        seen[name] = service.toString()
        if (service.toString().isEmpty()) problems.add("dockerOnly alias $name has an empty service")
    }
    for ((alias, target) in seen) {
        if (target !in ids && target !in services) problems.add("alias $alias resolves to unknown target $target")
    }
    return problems
}

private fun apiJarLayoutProblems(root: java.io.File, jars: Map<*, *>): List<String> {
    val problems = mutableListOf<String>()
    for ((service, pathValue) in jars) {
        val path = pathValue.toString()
        if (!path.contains("/build/")) {
            problems.add("apiJars[$service] lacks /build/: $path")
            continue
        }
        val parts = path.split("/")
        if (parts.size <= 4) problems.add("apiJars[$service] path too short: $path")
        if (parts.getOrNull(parts.size - 2) != "libs") problems.add("apiJars[$service] not under libs/: $path")
        if (!path.endsWith(".jar")) problems.add("apiJars[$service] does not end in .jar: $path")
        val projectDir = parts.dropLast(3).fold(root) { acc, part -> java.io.File(acc, part) }
        if (projectDir.name != "api") problems.add("apiJars[$service] project dir is not api/: $path")
        if (!projectDir.isDirectory) problems.add("apiJars[$service] missing project dir $projectDir")
        if (!java.io.File(projectDir, "build.gradle.kts").isFile) {
            problems.add("apiJars[$service] missing build.gradle.kts in $projectDir")
        }
    }
    return problems
}
