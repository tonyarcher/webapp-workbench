package workbench

import org.gradle.api.Project
import org.gradle.api.tasks.Exec
import org.gradle.api.tasks.TaskProvider
import org.gradle.kotlin.dsl.register

/*
 * JS/Kotlin build task registration (npmInstall, per-workspace buildNode
 * chain, buildJvm, buildAll, checkAll), moved out of the root script so
 * build.gradle.kts stays a thin registration shell. Logic unchanged.
 */

fun Project.registerNodeBuildTasks() {
    val windows = System.getProperty("os.name").lowercase().contains("windows")
    val bunCommand = if (windows) "bun.exe" else "bun"
    val npmCommand = if (windows) "npm.cmd" else "npm"
    val useBun = try {
        ProcessBuilder(bunCommand, "--version").start().waitFor() == 0
    } catch (_: Exception) {
        false
    }
    val jsCommand = if (useBun) bunCommand else npmCommand

    // Install before anything else: workspace `prepare` scripts build package
    // `dist/` output that the apps compile against.
    tasks.register<Exec>("npmInstall") {
        group = "build"
        description = "Install JS deps at the repo root (workspace prepare scripts build package dist/)"
        workingDir = rootDir
        commandLine(jsCommand, "install")
    }

    // One Exec per JavaScript workspace, named for the workspace rather than the
    // app, so a workspace used by two apps is built once. vertical-scroll-component is a
    // workspace of both eightball and clipstack, and two `vite build`
    // runs writing one dist/ would corrupt it.
    //
    // Within an app the chain is ordered, because a package's dist/ must exist
    // before the app that bundles it. Across apps there is no ordering requirement,
    // but Gradle will not exploit that: `org.gradle.parallel` parallelizes across
    // *projects*, and every one of these tasks is in this single project, so they
    // run one at a time. Running them concurrently needs a task that forks the npm
    // processes itself, which measured 4s faster and then ran the machine out of
    // memory, so the serial chain stands.
    //
    // The Kotlin APIs are npm workspaces too, but buildJvm owns them, so they are
    // not part of this chain. jsWorkspacesOf classifies by the catalog's `services`
    // list rather than by a workspace's npm `build` script, so it stays correct when
    // the APIs carry no npm build shim.
    val appsToBuild = selectedApps().filter { app ->
        jsWorkspacesOf(app).any { workspace ->
            workspaceDirs[workspace] != null && file("${workspaceDirs[workspace]}/package.json").exists()
        }
    }

    val nodeTasks = LinkedHashMap<String, TaskProvider<Exec>>()
    val nodeChains = mutableListOf<TaskProvider<Exec>>()
    appsToBuild.forEach { app ->
        val mapping = appMappings.getValue(app)
        var previous: TaskProvider<Exec>? = null
        // Index within the JavaScript workspaces only, so the last one is the app
        // itself even when the catalog also lists Kotlin services for that app.
        val jsWorkspaces = jsWorkspacesOf(app).filter { workspace ->
            workspaceDirs[workspace] != null && file("${workspaceDirs[workspace]}/package.json").exists()
        }
        jsWorkspaces.forEachIndexed { index, workspace ->
            val isLast = index == jsWorkspaces.lastIndex
            if (isLast && workspace in nodeTasks) {
                // Two apps cannot share the workspace that carries their subpath
                // base: the baked APP_BASE_PATH would differ, so one build cannot
                // serve both. Fail here rather than silently bake the first app's
                // base into the second app's assets.
                error(
                    "$workspace is the app workspace of more than one app, so each " +
                        "needs its own APP_BASE_PATH; it cannot be built once for both",
                )
            }
            // Snapshot the chain tail into a val: the configuration closure below
            // captures it, and Kotlin cannot smart-cast a captured `var`.
            val prior = previous
            val task = nodeTasks[workspace] ?: tasks
                .register<Exec>(nodeTaskName(workspace)) {
                    group = "build"
                    description = "Build $workspace"
                    dependsOn("npmInstall")
                    if (prior != null) {
                        dependsOn(prior)
                    }
                    workingDir = rootDir
                    // Only the app workspace carries the subpath base; libraries do not.
                    if (isLast && mapping.basePath.isNotEmpty()) {
                        environment("APP_BASE_PATH", mapping.basePath)
                    } else {
                        // Never inherit a stray value (Vite would bake it in).
                        environment("APP_BASE_PATH", "")
                    }
                    // A library workspace may have no build step at all: user-client
                    // ships TypeScript sources and only needs its test and typecheck.
                    // A hardcoded `npm run build` there exits 1 with "Missing script".
                    //
                    // An Exec task cannot be left without a commandLine, so the no-op
                    // case runs a command that always succeeds. The task still exists
                    // because it carries the dependsOn edges that order this workspace
                    // before the app that imports it, and that ordering is the whole
                    // reason it is registered rather than skipped.
                    val script = if (isLast) mapping.buildScript else "build"
                    if (!isLast && !hasBuildScript(workspace)) {
                        commandLine(jsCommand, "--version")
                        doLast { logger.info("$workspace has no build script; nothing to build") }
                    } else if (useBun) {
                        commandLine(bunCommand, "run", "--filter", workspace, script)
                    } else {
                        commandLine(npmCommand, "run", script, "-w", workspace)
                    }
                }
                .also { nodeTasks[workspace] = it }
            previous = task
        }
        previous?.let { nodeChains.add(it) }
    }

    tasks.register("buildNode") {
        group = "build"
        description = "Build the selected JS workspaces (per-app APP_BASE_PATH)"
        // Every workspace task declares npmInstall, so an empty nodeChains (an
        // API-only selection like -Papps=times-up-api) reaches no npm at all rather than
        // running the six package `prepare` builds for artifacts no service ships.
        dependsOn(nodeChains)
    }

    tasks.register("buildJvm") {
        group = "build"
        description = "Build Kotlin API boot jars"
        val services = filteredServices()
        dependsOn(
            subprojects
                .filter { appFilter.isEmpty() || it.name in services }
                .map { "${it.path}:bootJar" },
        )
    }

    tasks.register("buildBlood") {
        group = "build"
        description = "Build Blood native API binaries (Linux x86-64 via WSL2 or Linux host)"
        doLast {
            val wanted = filteredServices()
            val binaries = appCatalog.nativeBinaries.filter { (service, _) -> appFilter.isEmpty() || service in wanted }
            for ((service, path) in binaries) {
                val out = file(path)
                out.parentFile.mkdirs()
                val source = file(path.substringBeforeLast('/')).parentFile
                val isWindows = System.getProperty("os.name").lowercase().contains("win")
                val srcDir = if (isWindows) {
                    "/mnt/c/" +
                        source.absolutePath.replace('\\', '/').removePrefix("C:/").lowercase()
                } else {
                    source.absolutePath
                }
                val outPath = if (isWindows) {
                    "/mnt/c/" +
                        out.absolutePath.replace('\\', '/').removePrefix("C:/").lowercase()
                } else {
                    out.absolutePath
                }
                val script = listOf(
                    "export PATH=\$HOME/.blood/bin:\$PATH",
                    "cd '$srcDir'",
                    "blood check && blood test && blood lint && blood build -o '$outPath'",
                ).joinToString("; ")
                val argv = if (isWindows) {
                    listOf("wsl", "-d", "Ubuntu", "--", "bash", "-lc", script)
                } else {
                    listOf("bash", "-lc", script)
                }
                val result = runCapture(rootDir, argv)
                if (result.code != 0) error("buildBlood failed for $service:\n${result.stdout}\n${result.stderr}")
            }
        }
    }

    tasks.register("buildBloodWasm") {
        group = "build"
        description = "Build opt-in WASI preview1 .wasm artifacts for Blood APIs (times-up-api-blood)"
        doLast {
            val wanted = filteredServices()
            val binaries = appCatalog.nativeBinaries.filter { (service, _) ->
                (appFilter.isEmpty() || service in wanted) && service == "times-up-api-blood"
            }
            for ((service, path) in binaries) {
                val nativeOut = file(path)
                val out = file(nativeOut.parentFile.path + "/" + nativeOut.nameWithoutExtension + ".wasm")
                out.parentFile.mkdirs()
                val source = nativeOut.parentFile.parentFile
                val isWindows = System.getProperty("os.name").lowercase().contains("win")
                val srcDir = if (isWindows) {
                    "/mnt/c/" + source.absolutePath.replace('\\', '/').removePrefix("C:/").lowercase()
                } else {
                    source.absolutePath
                }
                val outPath = if (isWindows) {
                    "/mnt/c/" + out.absolutePath.replace('\\', '/').removePrefix("C:/").lowercase()
                } else {
                    out.absolutePath
                }
                val script = listOf(
                    "export PATH=\$HOME/.blood/bin:\$PATH",
                    "cd '$srcDir'",
                    "blood check && blood lint && blood build --target wasm32-wasip1 --release -o '$outPath'",
                ).joinToString("; ")
                val argv = if (isWindows) {
                    listOf("wsl", "-d", "Ubuntu", "--", "bash", "-lc", script)
                } else {
                    listOf("bash", "-lc", script)
                }
                val buildResult = runCapture(rootDir, argv)
                if (buildResult.code !=
                    0
                ) {
                    error("buildBloodWasm failed for $service:\n" + buildResult.stdout + "\n" + buildResult.stderr)
                }
            }
        }
    }
    tasks.register("buildAll") {
        group = "build"
        description = "Build JS workspaces and every Kotlin API boot jar"
        dependsOn("buildJvm", "buildNode")
    }

    tasks.register("checkAll") {
        group = "verification"
        description = "Run every Kotlin API's tests, detekt, and Jacoco gates"
        dependsOn(subprojects.map { "${it.path}:check" })
    }
}

/** Task names cannot hold `@` or the `/` path separator, so flatten them. */
private fun nodeTaskName(workspace: String): String = "buildNode-" + workspace.replace("@", "").replace("/", "-")
