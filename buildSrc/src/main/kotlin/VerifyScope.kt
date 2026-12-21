package workbench

/*
 * Git and npm-workspace discovery for scoped verification. Ported from
 * tools/verify_scope.py; the VERIFY_CHANGED_FILES contract is unchanged so
 * tools/pre_push.py can still hand the Kotlin verify task an exact file list.
 */

internal fun gitNulNames(root: java.io.File, args: List<String>): Set<String> {
    val result = runCapture(root, listOf("git") + args)
    check(result.code == 0) {
        "git ${args.firstOrNull() ?: ""} failed with code ${result.code}: ${result.stderr.trim()}"
    }
    return result.stdout.split('\u0000').filter { it.isNotEmpty() }.toSet()
}

private fun resolveKept(root: java.io.File, names: Iterable<String>, skipDirs: Set<String>): List<java.io.File> {
    val kept = mutableListOf<java.io.File>()
    val rootCanonical = root.canonicalFile
    for (name in names) {
        val resolved = java.io.File(rootCanonical, name).canonicalFile
        if (!resolved.isFile) continue
        if (!resolved.toPath().startsWith(rootCanonical.toPath())) continue
        val relative = resolved.relativeTo(rootCanonical)
        val parts = relative.path.split(java.io.File.separatorChar)
        if (parts.any { it in skipDirs }) continue
        kept.add(resolved)
    }
    return kept
}

/** Explicit changed-file list from the environment, or null when unset/unreadable. */
internal fun explicitNames(env: Map<String, String>): List<String>? {
    var explicit: String? = null
    val fileEnv = env["VERIFY_CHANGED_FILES_FILE"]
    if (!fileEnv.isNullOrEmpty()) {
        explicit = try {
            java.io.File(fileEnv).readText()
        } catch (_: Exception) {
            null
        }
    }
    if (explicit == null) explicit = env["VERIFY_CHANGED_FILES"]
    if (explicit.isNullOrEmpty()) return null
    // Present but malformed fails closed (empty scope), as the Python did:
    // a corrupt handoff must never widen the check to whatever git reports.
    val parsed = try {
        groovy.json.JsonSlurper().parseText(explicit)
    } catch (_: Exception) {
        return emptyList()
    }
    if (parsed !is List<*>) return emptyList()
    return parsed.filterIsInstance<String>()
}

/**
 * Tracked modifications plus untracked files, excluding generated trees.
 * A caller (the pre-push hook) can pass an explicit JSON array of
 * repo-relative paths so the same scoped check covers a pushed range.
 */
internal fun changedFiles(
    root: java.io.File,
    skipDirs: Set<String>,
    env: Map<String, String> = System.getenv(),
): List<java.io.File> {
    val explicit = explicitNames(env)
    if (explicit != null) return resolveKept(root, explicit, skipDirs)
    val tracked = gitNulNames(root, listOf("diff", "--name-only", "-z", "HEAD", "--"))
    val untracked = gitNulNames(root, listOf("ls-files", "--others", "--exclude-standard", "-z"))
    return resolveKept(root, (tracked + untracked).sorted(), skipDirs)
}

internal fun jsToolCommand(): String = if (endpointOnPath("bun") != null) "bun" else "npm"

/** Typecheck only JS workspaces represented by the selected files. */
internal fun workspaceTypechecks(
    root: java.io.File,
    files: List<java.io.File>,
    tool: String = jsToolCommand(),
): List<VerifyCheck> {
    val workspaces = sortedSetOf<String>()
    var full = false
    val rootCanonical = root.canonicalFile
    for (path in files) {
        val isTsConfig = suffixOf(path) == ".json" && path.name.startsWith("tsconfig")
        val judged = suffixOf(path) in TYPESCRIPT_SUFFIXES || path.name == "package.json" || isTsConfig
        if (!judged) continue
        var candidate: java.io.File? = path.absoluteFile.parentFile
        var manifest: java.io.File? = null
        while (candidate != null && candidate.canonicalFile.toPath().startsWith(rootCanonical.toPath())) {
            val packageFile = java.io.File(candidate, "package.json")
            if (packageFile.isFile) {
                manifest = packageFile
                break
            }
            if (candidate.canonicalFile == rootCanonical) break
            candidate = candidate.parentFile
        }
        if (manifest == null || manifest.canonicalFile == java.io.File(rootCanonical, "package.json")) {
            full = true
            continue
        }
        val name = try {
            packageJson(manifest)?.get("name") as? String
        } catch (_: Exception) {
            null
        }
        if (!name.isNullOrEmpty()) workspaces.add(name)
    }
    if (full) return listOf(VerifyCheck("tsc", tool, listOf(tool, "run", "typecheck")))
    return workspaces.map { name ->
        val argv = if (tool == "bun") {
            listOf(tool, "run", "--filter", name, "--if-present", "typecheck")
        } else {
            listOf(tool, "run", "typecheck", "--workspace", name, "--if-present")
        }
        VerifyCheck("tsc[$name]", tool, argv)
    }
}
