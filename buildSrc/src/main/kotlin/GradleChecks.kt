package workbench

/*
 * Task-graph checks ported from tools/gradle_test.py: every workspace
 * apps.json declares is one Gradle can find, API-only selections never reach
 * npm, shared workspaces build once, packages build before their consumers,
 * deploy preflight precedes any build work, and every API reads the one
 * repo-root Detekt config. Dry-run tests shell to the wrapper (no Python).
 */

/** Workspace apps.json names -> the apps that declare each. */
internal fun declaredWorkspaces(root: java.io.File): Map<String, List<String>> {
    val catalog = loadCatalogMap(root)
    val declared = LinkedHashMap<String, MutableList<String>>()
    for (entry in catalogAppEntries(catalog)) {
        val appId = entry["id"].toString()
        val workspaces = entry["workspaces"] as? List<*> ?: continue
        for (workspace in workspaces) {
            declared.getOrPut(workspace.toString()) { mutableListOf() }.add(appId)
        }
    }
    return declared
}

/** Workspace name -> repo-relative directory, by walking the roots Gradle scans. */
internal fun discoverableWorkspaces(root: java.io.File, scanRoots: List<String> = listOf("apps")): Map<String, String> {
    val found = LinkedHashMap<String, String>()
    for (scanRoot in scanRoots) {
        val base = java.io.File(root, scanRoot)
        if (!base.isDirectory) continue
        base.walkTopDown()
            .onEnter { entry -> entry == base || !entry.isDirectory || entry.name !in setOf("node_modules", "build") }
            .filter { it.isFile && it.name == "package.json" }
            .forEach { manifest ->
                val relative = manifest.relativeTo(root)
                val parts = relative.path.split(java.io.File.separatorChar)
                if ("node_modules" in parts || "build" in parts) return@forEach
                val data = try {
                    packageJson(manifest)
                } catch (_: Exception) {
                    null
                }
                val name = data?.get("name") as? String ?: return@forEach
                found[name] = manifest.parentFile.relativeTo(root).invariantSeparatorsPath
            }
    }
    return found
}

/** Workspaces that exist on disk but are deliberately not app workspaces. */
val UNDECLARED_BY_DESIGN: Set<String> = setOf(
    "sloan",
    "@sloan/shared",
    "app-config",
    "safe-url",
    "sim-rng",
    "hash-history",
    "query-client",
    "virtualizer",
)

/** The wrapper command `./gradlew ... --dry-run` output, or a failed assertion. */
internal fun gradleDryRun(root: java.io.File, vararg args: String): String {
    val wrapper = if (System.getProperty("os.name")?.lowercase()?.contains("windows") == true) {
        java.io.File(root, "gradlew.bat").absolutePath
    } else {
        java.io.File(root, "gradlew").absolutePath
    }
    val command = listOf(wrapper) + args.toList() + listOf("--dry-run", "--console=plain", "-q")
    val process = ProcessBuilder(command)
        .directory(root)
        .redirectErrorStream(true)
        .start()
    val finished = process.waitFor(300, java.util.concurrent.TimeUnit.SECONDS)
    if (!finished) {
        process.destroyForcibly()
        error("dry run timed out after 300s: ${command.joinToString(" ")}")
    }
    val output = process.inputStream.readBytes().decodeToString()
    check(process.exitValue() == 0) { "${command.joinToString(" ")} exited ${process.exitValue()}\n$output" }
    return output
}

/** True when the Gradle wrapper is present (the python version mirrored gradle_command). */
internal fun gradleWrapperAvailable(root: java.io.File): Boolean =
    java.io.File(root, "gradlew").isFile || java.io.File(root, "gradlew.bat").isFile
