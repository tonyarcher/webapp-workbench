package workbench

import org.gradle.api.Project
import org.gradle.api.tasks.Exec
import org.gradle.kotlin.dsl.register

/*
 * Pre-push gate registration and the toolTests runner. The gate used to be a
 * Python script spawning nested Gradle builds; spawning Gradle from inside
 * a Gradle daemon deadlocks on the project lock, so prePush is now a
 * lifecycle task wired at configuration time: git diff checks become Exec
 * tasks, verify/toolTests/checkAll/api tasks become real dependencies, and
 * per-workspace npm steps become chained Exec tasks. The plan (ranges,
 * files, workspaces, APIs) is computed only when prePush is requested.
 * Tool tests are buildSrc JUnit suites run via the nested wrapper (-p
 * buildSrc is a different project, so no lock conflict); no Python runs.
 */

internal fun gradleWrapperArgs(root: java.io.File): List<String> {
    // --no-daemon is load-bearing for the nested buildSrc invocation: a client
    // would otherwise queue on the busy outer daemon forever.
    val windows = System.getProperty("os.name")?.lowercase()?.contains("windows") == true
    return if (windows) {
        listOf("cmd", "/c", java.io.File(root, "gradlew.bat").absolutePath, "--no-daemon")
    } else {
        listOf(java.io.File(root, "gradlew").absolutePath, "--no-daemon")
    }
}

private fun npmCommandLine(args: List<String>): List<String> {
    val windows = System.getProperty("os.name")?.lowercase()?.contains("windows") == true
    val npm = endpointOnPath("npm") ?: "npm"
    return if (windows) listOf("cmd", "/c", npm) + args else listOf(npm) + args
}

data class PrePushPlan(
    val ranges: List<Pair<String, String>>,
    val files: List<String>,
    val workspaces: Map<String, java.io.File>,
    val apis: List<String>,
    val buildInputs: Boolean,
)

internal fun computePrePushPlan(root: java.io.File, refsLines: List<String>): PrePushPlan {
    val pairs = parseRefLines(refsLines)
    val ranges = pushRangesFrom(pairs) { local, candidate -> gitMergeBase(root, local, candidate) }
    val files = prePushChangedFiles(root, ranges)
    return PrePushPlan(
        ranges = ranges,
        files = files,
        workspaces = affectedWorkspaces(root, files, rootManifestAffectsAll(root, ranges)),
        apis = apiServicesForFiles(root, files),
        buildInputs = buildInputsChanged(files),
    )
}

private fun jsonStringList(names: List<String>): String = names.joinToString(prefix = "[", postfix = "]") { name ->
    "\"" + name.replace("\\", "\\\\").replace("\"", "\\\"") + "\""
}

private fun prePushRequested(project: Project): Boolean = project.gradle.startParameter.taskNames.any { raw ->
    raw.split(":").last().split(" ").first() == "prePush"
}

/** Register the prePush lifecycle task and its in-graph gate dependencies. */
fun Project.registerPrePushTasks() {
    if (!prePushRequested(this)) {
        tasks.register("prePush") {
            group = "verification"
            description = "Local pre-push gate (plan computed when requested)"
        }
        return
    }
    val refsFile = (findProperty("prePushRefsFile") as? String) ?: System.getenv("PRE_PUSH_REFS_FILE")
    val refsLines = refsFile?.let { path ->
        java.io.File(path).takeIf { it.isFile }?.readLines()
    } ?: emptyList()
    val plan = computePrePushPlan(rootDir, refsLines)
    // The gate's verify/toolTests steps are scoped by definition (the Python
    // step passed --changed); in-graph they read the same project property a
    // CLI -Pchanged would set.
    extensions.extraProperties["changed"] = "true"

    // The pushed-range file list rides in a temp file, not the process env:
    // a few hundred paths JSON-encoded overflow the Windows env block.
    var changedPath: java.io.File? = null
    if (plan.files.isNotEmpty()) {
        changedPath = java.io.File.createTempFile("pre-push-changed-", ".json").apply {
            writeText(jsonStringList(plan.files))
        }
        // verify honors the pushed range only; toolTests scopes whenever files exist.
        extensions.extraProperties["toolTestsChangedFile"] = changedPath.absolutePath
        if (plan.ranges.isNotEmpty()) {
            extensions.extraProperties["changedFile"] = changedPath.absolutePath
        }
    }

    val gateTasks = mutableListOf<Any>()
    // git diff --check over the pushed range (or the working tree).
    val diffRanges = if (plan.ranges.isNotEmpty()) plan.ranges else listOf("" to "")
    diffRanges.forEachIndexed { index, (base, tip) ->
        val range = if (base.isEmpty()) null else "$base..$tip"
        gateTasks.add(
            tasks.register<Exec>("prePushDiffCheck$index") {
                group = "verification"
                description = if (range != null) "git diff --check $range" else "git diff --check"
                workingDir = rootDir
                val argv = mutableListOf("git", "diff", "--check")
                if (range != null) argv.add(range)
                argv.add("--")
                commandLine(argv)
            },
        )
    }
    gateTasks.add("verify")
    gateTasks.add("toolTests")
    if (plan.buildInputs) gateTasks.add("checkAll")
    if ("apps.json" in plan.files) gateTasks.add("projects")

    // Per-workspace npm chains (typecheck, build, test, e2e when e2e changed).
    val e2eChanged = plan.files.any { "/e2e/" in "/$it" }
    val wsScripts = listOf("typecheck", "build", "test") + if (e2eChanged) listOf("test:e2e") else emptyList()
    val catalog = allWorkspaces(rootDir)
    for (wsName in orderedWorkspaces(catalog, plan.workspaces.keys)) {
        var previous: org.gradle.api.tasks.TaskProvider<Exec>? = null
        for (script in wsScripts) {
            val taskName = "prePushNpm-" + wsName.replace("@", "").replace("/", "-") + "-" + script.replace(":", "-")
            val prior = previous
            val task = tasks.register<Exec>(taskName) {
                group = "verification"
                description = "npm run $script -w $wsName (if present)"
                workingDir = rootDir
                commandLine(npmCommandLine(listOf("run", script, "--workspace", wsName, "--if-present")))
                if (prior != null) dependsOn(prior)
            }
            previous = task
            gateTasks.add(task)
        }
    }

    // Per-API detekt always; tests scoped to changed files (full when unscoped or capped).
    // Never scope when checkAll is in the gate: its JaCoCo verification would
    // then measure a filtered run against the full coverage floor.
    for (service in plan.apis) {
        gateTasks.add(":$service:detekt")
        val classes = if (plan.buildInputs) {
            emptyList()
        } else {
            capScopedClasses(kotlinTestClasses(rootDir, plan.files, service))
        }
        if (classes.isNotEmpty()) {
            // Lazy: the API subproject is not evaluated yet while the root
            // configures prePush, so named("test") would fail here.
            project(":$service").tasks.withType(org.gradle.api.tasks.testing.Test::class.java).configureEach {
                filter {
                    classes.forEach { includeTestsMatching(it) }
                }
            }
        }
        gateTasks.add(":$service:test")
    }

    val prePushTask = tasks.register("prePush") {
        group = "verification"
        description = "Local pre-push gate over the pushed range (-PprePushRefsFile=<hook stdin file>)"
        dependsOn(gateTasks)
        doLast {
            val wsLabel = plan.workspaces.keys.sorted().joinToString(", ").ifEmpty { "none" }
            println("pre-push: ${plan.files.size} changed files, workspaces: $wsLabel")
            if (plan.buildInputs) println("pre-push: build inputs changed")
            if (plan.apis.isNotEmpty()) println("pre-push: changed APIs: ${plan.apis.joinToString(", ")}")
            println("pre-push: all gates passed")
        }
    }
    if (changedPath != null) {
        val pathToDelete = changedPath
        val cleanup = tasks.register("prePushCleanupTmp") {
            group = "verification"
            description = "Delete the pre-push changed-files temp file"
            doLast { pathToDelete.delete() }
        }
        prePushTask.configure { finalizedBy(cleanup) }
    }
}

/** Changed-file list from the environment contract, with -PchangedFile winning. */
internal fun changedListFromEnv(env: Map<String, String>): List<String> = explicitNames(env) ?: emptyList()

/** JUnit test classes covering changed files, by path rules (slow dry-run suite only on build-file changes). */
internal fun scopedBuildSrcTests(files: List<String>): List<String> {
    val classes = sortedSetOf<String>()
    var runAllFast = false
    var runDryRun = false
    for (path in files) {
        when {
            path == ".github/workflows/ci.yml" -> classes.addAll(
                listOf("workbench.CiFlagsTest", "workbench.CiAuditMatrixTest"),
            )

            path == "build.gradle.kts" || path == "settings.gradle.kts" -> {
                runDryRun = true
                classes.add("workbench.GradleChecksTest")
            }

            path == "apps.json" -> {
                runDryRun = true
                classes.addAll(listOf("workbench.AppsCatalogChecksTest", "workbench.DocRotTest"))
            }

            path.startsWith("buildSrc/src/main/kotlin/Verify") -> classes.add("workbench.VerifySupportTest")

            path.startsWith("buildSrc/src/main/kotlin/Deploy") -> classes.addAll(
                listOf("workbench.DeployPreflightVerifyTest", "workbench.DeployWiringTest"),
            )

            path.startsWith("buildSrc/src/main/kotlin/ComposeSupport") -> classes.add("workbench.ComposeSupportTest")

            path.startsWith("buildSrc/src/main/kotlin/App") -> classes.addAll(
                listOf("workbench.AppsCatalogChecksTest", "workbench.GradleChecksTest"),
            )

            path.startsWith("buildSrc/src/main/kotlin/DocClaims") -> classes.addAll(
                listOf("workbench.DocRotTest", "workbench.CiAuditMatrixTest"),
            )

            path.startsWith("buildSrc/src/main/kotlin/CiFlags") -> classes.add("workbench.CiFlagsTest")

            path.startsWith("buildSrc/src/main/kotlin/SchemaDocs") -> classes.addAll(
                listOf("workbench.SchemaDocsRenderTest", "workbench.SchemaDocsRunTest"),
            )

            path.startsWith("buildSrc/src/main/kotlin/UpdateVersions") -> classes.add("workbench.UpdateVersionsTest")

            path.startsWith("buildSrc/src/main/kotlin/PrePush") ||
                path.startsWith("buildSrc/src/main/kotlin/StepRunner") -> classes.addAll(
                listOf(
                    "workbench.PrePushPureTest",
                    "workbench.PrePushWorkspacesTest",
                    "workbench.PrePushKotlinClassesTest",
                    "workbench.ChangedListEnvTest",
                ),
            )

            path.startsWith(
                "buildSrc/src/main/kotlin/AppsCatalogChecks",
            ) -> classes.add("workbench.AppsCatalogChecksTest")

            path.startsWith("buildSrc/src/main/kotlin/RepoHygieneChecks") -> classes.addAll(
                listOf("workbench.LockfileChecksTest", "workbench.RepoHygieneChecksTest"),
            )

            path.startsWith("buildSrc/src/main/kotlin/A11yHandlers") -> classes.add("workbench.A11yHandlersTest")

            path.startsWith("buildSrc/src/main/kotlin/Gateway") -> classes.addAll(
                listOf("workbench.GatewaySupportTest", "workbench.GatewayCertsSourceTest"),
            )

            path.startsWith("buildSrc/src/main/kotlin/S3") -> classes.addAll(
                listOf("workbench.S3SupportTest", "workbench.S3CspTest"),
            )

            path.startsWith("buildSrc/src/main/kotlin/InstallTools") -> classes.add("workbench.InstallToolsTest")

            path.startsWith("buildSrc/src/main/kotlin/GradleChecks") -> classes.add("workbench.GradleChecksTest")

            path.startsWith("buildSrc/") -> runAllFast = true

            else -> Unit
        }
    }
    // Dry-run ordering is verified structurally (mustRunAfter wiring) and by
    // manual dry-run; nested Gradle dry-runs inside buildSrc tests contend
    // with the daemon and were removed.
    if (runDryRun) classes.add("workbench.GradleChecksTest")
    if (runAllFast) return listOf("*")
    return classes.toList()
}

private fun runBuildSrcTests(root: java.io.File, classFilters: List<String>): Int {
    val argv = gradleWrapperArgs(root).toMutableList()
    argv.add("-p")
    argv.add("buildSrc")
    argv.add("test")
    argv.add("--console=plain")
    for (filter in classFilters) {
        argv.add("--tests")
        argv.add(filter)
    }
    println("tool tests: " + argv.joinToString(" "))
    val builder = ProcessBuilder(argv).directory(root)
    builder.inheritIO()
    return builder.start().waitFor()
}

/**
 * Run the buildSrc JUnit suites (full, or scoped to changed files with
 * -Pchanged). No Python: every regular-path suite is JUnit now, and this
 * task delegates to the buildSrc test task on the nested wrapper.
 */
fun Project.runToolTests(): Int {
    val scoped = findProperty("changed") != null
    if (!scoped) {
        return runBuildSrcTests(rootDir, emptyList())
    }
    val env = System.getenv().toMutableMap()
    (findProperty("toolTestsChangedFile") as? String)?.let { env["VERIFY_CHANGED_FILES_FILE"] = it }
    (findProperty("changedFile") as? String)?.let { env["VERIFY_CHANGED_FILES_FILE"] = it }
    val files = changedListFromEnv(env)
    if (files.isEmpty()) {
        println("tool tests: -Pchanged got no changed files; nothing to run")
        return 0
    }
    val classes = scopedBuildSrcTests(files)
    if (classes.isEmpty()) {
        println("tool tests: no changed buildSrc sources; nothing to run")
        return 0
    }
    println("tool tests: " + classes.joinToString(" "))
    val filters = if (classes == listOf("*")) {
        listOf("workbench.*")
    } else {
        classes
    }
    return runBuildSrcTests(rootDir, filters)
}
