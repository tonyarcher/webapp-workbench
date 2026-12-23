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
 * per-workspace JS steps become chained Exec tasks. The plan (ranges,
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

private data class PrePushConfig(
    val mode: String,
    val diffCheck: Boolean,
    val verify: Boolean,
    val toolTests: Boolean,
    val checkAll: Boolean,
    val typecheck: Boolean,
    val build: Boolean,
    val test: Boolean,
    val e2e: Boolean,
    val apiDetekt: Boolean,
    val apiTest: Boolean,
    val testScope: String,
)

private fun Project.prePushFlag(name: String, default: Boolean): Boolean {
    val raw = findProperty(name) as? String
    return when (raw?.trim()?.lowercase()) {
        null, "" -> default
        "1", "true", "yes", "on" -> true
        "0", "false", "no", "off" -> false
        else -> default
    }
}

private fun Project.prePushConfig(hasChangedFiles: Boolean): PrePushConfig {
    val mode = ((findProperty("prePushMode") as? String) ?: "simple")
        .trim()
        .lowercase()
        .ifEmpty { "simple" }
    val full = mode == "full" || mode == "ci"
    val testScope = ((findProperty("prePushTestScope") as? String) ?: if (full) "full" else "changed")
        .trim()
        .lowercase()
        .ifEmpty { if (full) "full" else "changed" }
    return PrePushConfig(
        mode = mode,
        diffCheck = prePushFlag("prePushDiffCheck", true),
        verify = prePushFlag("prePushVerify", full),
        toolTests = prePushFlag("prePushToolTests", full),
        checkAll = prePushFlag("prePushCheckAll", full),
        typecheck = prePushFlag("prePushTypecheck", full),
        build = prePushFlag("prePushBuild", full),
        test = prePushFlag("prePushTest", true),
        e2e = prePushFlag("prePushE2e", full),
        apiDetekt = prePushFlag("prePushApiDetekt", full),
        apiTest = prePushFlag("prePushApiTest", true),
        testScope = testScope,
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
    val config = prePushConfig(plan.files.isNotEmpty())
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
    if (config.diffCheck) {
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
    }
    if (config.verify) gateTasks.add("verify")
    if (config.toolTests) gateTasks.add("toolTests")
    if (config.checkAll && plan.buildInputs) gateTasks.add("checkAll")
    if (config.verify && "apps.json" in plan.files) gateTasks.add("projects")

    // Per-workspace JS chain (simple default: test on changed workspaces; full adds typecheck/build).
    val catalog = allWorkspaces(rootDir)
    for (wsName in orderedWorkspaces(catalog, plan.workspaces.keys)) {
        var previous: org.gradle.api.tasks.TaskProvider<Exec>? = null
        val wsDir = catalog[wsName]?.first
        val manifest = wsDir?.let { java.io.File(it, "package.json") }
        val wsScripts = buildList {
            if (config.typecheck) add("typecheck")
            if (config.build) add("build")
            if (config.test) {
                val focused = config.testScope == "changed" && wsDir != null && workspaceHasScript(wsDir, "test:unit")
                add(if (focused) "test:unit" else "test")
            }
            if (config.e2e && plan.files.any { "/e2e/" in "/$it" }) add("test:e2e")
        }
        for (script in wsScripts) {
            val declared = manifest?.let {
                (packageJson(it)?.get("scripts") as? Map<*, *>)?.containsKey(script) == true
            } ?: true
            if (!declared) continue
            val taskName = "prePushJs-" + wsName.replace("@", "").replace("/", "-") + "-" + script.replace(":", "-")
            val prior = previous
            val tool =
                (findProperty("jsTool") as? String)?.trim()?.lowercase()?.takeIf {
                    it == "bun" ||
                        it == "npm"
                }
                    ?: (endpointOnPath("bun")?.let { "bun" } ?: "npm")
            val task = tasks.register<Exec>(taskName) {
                group = "verification"
                description = "$tool run $script for $wsName (if present)"
                workingDir = rootDir
                val argv = if (tool == "bun") {
                    listOf("run", "--filter", wsName, "--if-present", script)
                } else {
                    listOf("run", script, "--workspace", wsName, "--if-present")
                }
                val windows = System.getProperty("os.name").lowercase().contains("windows")
                val cmd = if (windows) listOf("cmd", "/c", tool) + argv else listOf(tool) + argv
                commandLine(cmd)
                if (prior != null) dependsOn(prior)
            }
            previous = task
            gateTasks.add(task)
        }
    }

    // Changed API tests; detekt/checkAll are opt-in (full/CI mode).
    for (service in plan.apis) {
        if (config.apiDetekt) gateTasks.add(":$service:detekt")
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
        if (config.apiTest) {
            gateTasks.add(":$service:test")
            // The budget reads the JUnit XML those tests leave behind.
            tasks.named("testBudget").configure { mustRunAfter(":$service:test") }
            gateTasks.add("testBudget")
        }
    }
    // Ordered after the tests is not enough: a scoped run leaves older XML
    // beside the fresh files, so the budget also needs the run's scope and
    // start time. Only a pre-push invocation filters; a standalone testBudget
    // reads whatever is on disk.
    val prePushRequested = gradle.startParameter.taskNames.any { it.substringAfterLast(':') == "prePush" }
    if (plan.apis.isNotEmpty() && prePushRequested) {
        extensions.extraProperties["testBudgetSince"] = System.currentTimeMillis().toString()
        extensions.extraProperties["testBudgetServices"] = plan.apis.joinToString(",")
    }

    val prePushTask = tasks.register("prePush") {
        group = "verification"
        description =
            "Local pre-push gate over the pushed range (mode=${config.mode}; override with -PprePushMode=full)"
        dependsOn(gateTasks)
        doLast {
            val wsLabel = plan.workspaces.keys.sorted().joinToString(", ").ifEmpty { "none" }
            println("pre-push: mode=${config.mode} ${plan.files.size} changed files, workspaces: $wsLabel")
            if (plan.buildInputs) println("pre-push: build inputs changed")
            if (plan.apis.isNotEmpty()) println("pre-push: changed APIs: ${plan.apis.joinToString(", ")}")
            println("pre-push: gates passed")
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
    builder.redirectErrorStream(true)
    builder.redirectInput(ProcessBuilder.Redirect.INHERIT)
    val process = builder.start()
    process.inputStream.bufferedReader().forEachLine { println(it) }
    return process.waitFor()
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
