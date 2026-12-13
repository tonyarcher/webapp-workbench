/*
 * Root build for the Kotlin API modules.
 *
 * Each API stays independently buildable (cd apps/<app>/api && gradle build).
 * This file only ties them together under one invocation:
 *
 *   gradle buildAll    JS workspaces + every Kotlin API boot jar (API tests/detekt/Jacoco too)
 *   gradle buildJvm    Kotlin/Spring APIs only (bootJar)
 *   gradle buildNode   JS workspaces only (no APIs)
 *   gradle projects    included modules
 *
 * Limit either half to named apps with -Papps (ids, aliases, or folders).
 * An app name selects that app's own service; folder forms select both halves:
 *
 *   gradle buildNode -Papps=times-up     # the reader UI
 *   gradle buildJvm -Papps=apps/times-up # the reader's API half
 *   gradle buildJvm -Papps=times-up-api  # the API alone
 *
 * The Gradle wrapper is committed so a fresh clone and CI use the same Gradle
 * version. `gradle` from PATH also works and is what the Python entry points
 * fall back to.
 *
 * App selection, deploy support, and compose driving live in buildSrc
 * (AppMappings.kt, DeploySupport.kt, ComposeSupport.kt); this file registers
 * the tasks.
 */
import workbench.S3_SEED_KEYS
import workbench.apiJars
import workbench.appFilter
import workbench.appMappings
import workbench.composeBuildableServices
import workbench.composeCommand
import workbench.composeFile
import workbench.composeLine
import workbench.composePhasesFor
import workbench.dependencyClosure
import workbench.deployHas
import workbench.deployHelp
import workbench.deployServices
import workbench.deployValidate
import workbench.filteredServices
import workbench.gatewayEnv
import workbench.hasBuildScript
import workbench.jsWorkspacesOf
import workbench.prepareGateway
import workbench.publishAppAssets
import workbench.requireBuiltAssetsFitBase
import workbench.resolveDockerHost
import workbench.runProcess
import workbench.runSchemaDocsAfterDeploy
import workbench.s3Apps
import workbench.selectedApps
import workbench.servicesWithStaleGateway

val npmCommand = if (System.getProperty("os.name").lowercase().contains("windows")) {
    "npm.cmd"
} else {
    "npm"
}

// Install before anything else: workspace `prepare` scripts build package
// `dist/` output that the apps compile against.
tasks.register<Exec>("npmInstall") {
    group = "build"
    description = "npm install at the repo root (workspace prepare scripts build package dist/)"
    workingDir = rootDir
    commandLine(npmCommand, "install")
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
val appsToBuild = selectedApps().filter { jsWorkspacesOf(it).isNotEmpty() }

/** Task names cannot hold `@` or the `/` path separator, so flatten them. */
fun nodeTaskName(workspace: String): String = "buildNode-" + workspace.replace("@", "").replace("/", "-")

val nodeTasks = LinkedHashMap<String, TaskProvider<Exec>>()
val nodeChains = mutableListOf<TaskProvider<Exec>>()
appsToBuild.forEach { app ->
    val mapping = appMappings.getValue(app)
    var previous: TaskProvider<Exec>? = null
    // Index within the JavaScript workspaces only, so the last one is the app
    // itself even when the catalog also lists Kotlin services for that app.
    val jsWorkspaces = jsWorkspacesOf(app)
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
                    commandLine(npmCommand, "--version")
                    doLast { logger.info("$workspace has no build script; nothing to build") }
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

tasks.register("usage") {
    group = "help"
    description = "Show the root build and deploy usage"
    doLast {
        println(
            """
            Root build for webapp-workbench (Node + Kotlin).

              gradle buildAll    JS workspaces + every Kotlin API boot jar
              gradle buildJvm    Kotlin APIs only
              gradle buildNode   JS workspaces only
              gradle checkAll    API tests, detekt, Jacoco gates
              gradle deploy      build, render gateway, mint certs, compose up

            Limit either half to one app with -Papps (ids, aliases, or folders):
              gradle buildAll -Papps=times-up
              gradle buildJvm -Papps=apps/times-up

            ${deployHelp()}
            """.trimIndent(),
        )
    }
}

// ---------------------------------------------------------------------------
// Deploy (the port of scripts/deploy.py + gen_certs.py + render_gateway.py).
// Python is not involved: the gateway config renders here and certs are minted
// here, so build.py / deploy.py are thin `./gradlew` calls.
//
//   gradle deploy -Pargs="times-up"        rebuild one service
//   gradle deploy -Pargs="remote"     force the tunneled remote engine
//   gradle deploy -Pargs="down"       stop the stack
//   gradle deploy -Pargs="status"     compose ps
//   gradle deploy -Ppassthrough="-q"  pass args through to compose
//
// Tokens (no leading dashes): local remote no-build build-only down status help
// ---------------------------------------------------------------------------

tasks.register("deploy") {
    group = "deployment"
    description = "Build host artifacts, render the gateway, and drive docker compose"
    notCompatibleWithConfigurationCache("deploy reads env/files and shells out to Docker at execution time")
    val skipBuild = deployHas("no-build") || deployHas("down") || deployHas("status")
    if (deployHas("help")) {
        doLast { println(deployHelp()) }
        return@register
    }
    deployValidate()
    if (!skipBuild) {
        // Same app selection as -Papps (gradle deploy -Pargs=times-up -Papps=times-up).
        dependsOn("buildAll")
    }
    doLast {
        val services = deployServices()
        if (!skipBuild) {
            // Jars for the selected services; a bare deploy checks every API.
            val wanted = services.ifEmpty { apiJars.paths.keys.toList() }
            val missing = apiJars.paths.filterKeys { it in wanted }.values.filter { !file(it).exists() }
            if (missing.isNotEmpty()) {
                error("Missing Kotlin boot jars (run `gradle buildAll` first): ${missing.joinToString(", ")}")
            }
            // A dist/ left by a bare `npm run build` has Vite's default `/`
            // base, so the app is blank at its subpath. Check every catalog
            // app, not just the selected one: a containerless app's name
            // leaves the compose service list empty, which rebuilds every
            // image, and a stale dist would be baked in unnoticed.
            appMappings.keys.forEach { requireBuiltAssetsFitBase(it) }
        }
        val gatewayStale = prepareGateway(services)
        val seedEnv = gatewayEnv()
        // Publish every static app's assets to the object store when configured.
        // Gated on S3_BUCKET: absent means the same-origin nginx deploy. Each app
        // uses its own base path as the key suffix and its own dist directory
        // (both from the catalog), so a second app moving to S3 needs no change
        // here beyond its apps.json entry.
        if (!skipBuild && !deployHas("build-only")) {
            s3Apps(seedEnv, selectedApps().toSet()).forEach { app ->
                publishAppAssets(seedEnv, app)
            }
        }
        val dockerHost = resolveDockerHost()
        val env = mutableMapOf<String, String>()
        if (dockerHost.isNullOrEmpty()) {
            // Match the old docker_env(""): never inherit a remote context.
            env["DOCKER_HOST"] = ""
            env["DOCKER_CONTEXT"] = ""
        } else {
            env["DOCKER_HOST"] = dockerHost
            env["DOCKER_CONTEXT"] = ""
        }
        // One context upload for every service that shares the repo root.
        env["COMPOSE_BAKE"] = "true"
        env["BUILDKIT_PROGRESS"] = "plain"
        // Thread the S3/asset-origin seed through to compose so the process
        // environment overrides deploy/.env uniformly.
        for (key in S3_SEED_KEYS) seedEnv[key]?.let { env[key] = it }
        val compose = composeCommand()
        val label = if (dockerHost.isNullOrEmpty()) "local Docker" else "remote Docker ($dockerHost)"
        println("==> Using $label")
        // Selected deploys run build-then-up-no-build so only the named
        // services' images build; dependencies reuse existing images.
        // A dependency whose image is missing entirely (first deploy on a
        // clean engine) gets one build phase of its own before up.
        val effectiveServices = if (deployHas("down") || deployHas("status") || deployHas("no-build")) {
            services
        } else {
            servicesWithStaleGateway(services, gatewayStale)
        }
        val phases = composePhasesFor(effectiveServices)
        for ((index, args) in phases.withIndex()) {
            val command = composeLine(compose, args)
            println("==> ${command.joinToString(" ")}")
            val (code, _) = runProcess(command, env = env, inherit = true)
            if (code != 0) error("docker compose failed with code $code")
            if (index == 0 && phases.size > 1) {
                val composeText = file(project.composeFile).readText()
                val closure = dependencyClosure(composeText, effectiveServices)
                val buildable = composeBuildableServices(composeText)
                val missing = closure.minus(effectiveServices.toSet())
                    .filter { it in buildable }
                    .filter { dep ->
                        val (imagesCode, imagesOut) = runProcess(
                            compose + listOf("-f", project.composeFile, "images", "-q", dep),
                            env = env,
                        )
                        imagesCode != 0 || imagesOut.isBlank()
                    }
                if (missing.isNotEmpty()) {
                    val buildMissing = composeLine(compose, listOf("build") + missing)
                    println("==> ${buildMissing.joinToString(" ")}")
                    val (missingCode, _) = runProcess(buildMissing, env = env, inherit = true)
                    if (missingCode != 0) error("docker compose failed with code $missingCode")
                }
            }
        }
        // Docs track migrations: after an API deploy, regenerate the schema
        // pages so a Flyway update is reflected at /schemas/ without a manual
        // run. Derived view: failures warn, never fail the deploy.
        if (!skipBuild && !deployHas("build-only")) {
            runSchemaDocsAfterDeploy(services, env, seedEnv)
        }
    }
}
