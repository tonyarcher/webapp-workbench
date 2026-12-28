/*
 * Root build tying the JS workspaces and Kotlin APIs together under one
 * invocation. Registration bodies live in buildSrc (NodeBuildRegistration,
 * VerifyTaskRegistration, DeploySupport/ComposeSupport); this file wires
 * them up and registers the deploy task itself.
 *
 *   gradle buildAll    JS workspaces + every Kotlin API boot jar
 *   gradle buildBlood  Blood native API binaries (Linux / WSL2)
 *   gradle buildJvm    Kotlin/Spring APIs only (bootJar)
 *   gradle buildNode   JS workspaces only (no APIs)
 *   gradle verify      formatters and linters (see VerifySupport)
 *   gradle deploy      build, render gateway, mint certs, compose up
 *
 * Limit either half to named apps with -Papps (ids, aliases, or folders).
 * The Gradle wrapper is committed so a fresh clone and CI use the same
 * Gradle version. `gradle` from PATH also works.
 */
import workbench.S3_SEED_KEYS
import workbench.apiJars
import workbench.appMappings
import workbench.composeBuildableServices
import workbench.composeCommand
import workbench.composeFile
import workbench.composeLine
import workbench.composePhasesFor
import workbench.dependencyClosure
import workbench.deployFlagTokens
import workbench.deployHas
import workbench.deployHelp
import workbench.deployPreflight
import workbench.deployServices
import workbench.deployTokens
import workbench.deployValidate
import workbench.filteredApps
import workbench.gatewayEnv
import workbench.nativeBinaries
import workbench.prepareGateway
import workbench.publishAppAssets
import workbench.registerNodeBuildTasks
import workbench.registerToolTasks
import workbench.registerVerifyTasks
import workbench.requireBuiltAssetsFitBase
import workbench.resolveAppName
import workbench.resolveDockerHost
import workbench.runProcess
import workbench.runSchemaDocsAfterDeploy
import workbench.s3Apps
import workbench.selectedApps
import workbench.servicesWithStaleGateway
import workbench.shouldVerifyDeploy
import workbench.verifyDeployed

registerNodeBuildTasks()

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
              gradle verify      formatters and linters in check mode (-Pfix/-Pstrict/-Pchanged/-Pmodule)
              gradle deploy      build, render gateway, mint certs, compose up

            Limit either half to one app with -Papps (ids, aliases, or folders):
              gradle buildAll -Papps=times-up
              gradle buildJvm -Papps=apps/times-up

            ${deployHelp()}
            """.trimIndent(),
        )
    }
}

// Deploy tokens (no leading dashes): local remote no-build build-only down status help.
//   gradle deploy -Pargs="times-up"        rebuild one service
//   gradle deploy -Pargs="remote"          force the tunneled remote engine
//   gradle deploy -Pargs="down"            stop the stack
//   gradle deploy -Pargs="status"          compose ps
//   gradle deploy -Ppassthrough="-q"       pass args through to compose
registerVerifyTasks()

registerToolTasks()

tasks.register("deployPreflight") {
    group = "deployment"
    description = "Probe the SSH tunnel (and store forward) and heal it when down"
    notCompatibleWithConfigurationCache("deployPreflight probes sockets and shells out at execution time")
    doLast { deployPreflight() }
}

// Ordering: mustRunAfter on buildAll alone does not order the tasks it
// depends on, so the actual build-producing tasks are ordered against
// deployPreflight at graph-ready time. Standalone builds are unaffected:
// the constraint only applies when deployPreflight is in the graph.
gradle.taskGraph.whenReady {
    if (hasTask(":deployPreflight")) {
        allTasks
            .filter { it.name == "npmInstall" || it.name.startsWith("buildNode") || it.name == "bootJar" }
            .forEach { it.mustRunAfter(":deployPreflight") }
    }
}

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
    // Naming only containerless apps is an asset deploy: the gateway serves
    // them from the object store, so there is no image to build and no
    // service to restart. An API name, a folder form that expands to both
    // halves, or no name at all keeps the full deploy below.
    val namedApps =
        (
            filteredApps() +
                deployTokens()
                    .filterNot { it in deployFlagTokens || it.startsWith("-") }
                    .flatMap { resolveAppName(it) }
            ).distinct()
    val assetOnly =
        !skipBuild &&
            !deployHas("build-only") &&
            namedApps.isNotEmpty() &&
            namedApps.all { appMappings[it]?.containerless == true }
    // Heal a dead tunnel before any build runs, so a remote deploy never
    // wastes a full build and then fails (or worse, falls through to local).
    dependsOn("deployPreflight")
    if (!skipBuild) {
        if (assetOnly) {
            dependsOn("buildNode")
        } else {
            // Same app selection as -Papps (gradle deploy -Pargs=times-up -Papps=times-up).
            dependsOn("buildAll", "buildBlood")
            // The schema-docs explorer bundle rides along with API deploys.
            dependsOn("buildSchemaExplorer")
        }
    }
    doLast {
        if (assetOnly) {
            val env = gatewayEnv()
            // publishAppAssets skips silently when the bucket is unset; an
            // asset deploy must fail instead of reporting false success.
            check(env["S3_BUCKET"]?.trim().orEmpty().isNotEmpty()) {
                "deploy: S3_BUCKET is not set; refusing to report success without publishing"
            }
            val apps = s3Apps(env, namedApps.toSet())
            check(apps.isNotEmpty()) { "deploy: no S3 apps in the selection" }
            apps.forEach { app ->
                check(file("${app.distDir}/index.html").isFile) {
                    "deploy: ${app.id} has no built index.html at ${app.distDir}; the JS build did not produce it"
                }
                requireBuiltAssetsFitBase(app.id)
                publishAppAssets(env, app)
            }
            println("==> Assets published to S3 (no gateway or Docker update)")
            return@doLast
        }
        val services = deployServices()
        if (!skipBuild) {
            // Jars and native binaries for the selected services; a bare deploy checks every API.
            val wanted = services.ifEmpty { (apiJars.paths.keys + nativeBinaries.paths.keys).toList() }
            val missingJars = apiJars.paths.filterKeys { it in wanted }.values.filter { !file(it).exists() }
            if (missingJars.isNotEmpty()) {
                error("Missing Kotlin boot jars (run `gradle buildAll` first): ${missingJars.joinToString(", ")}")
            }
            val missingBinaries = nativeBinaries.paths.filterKeys { it in wanted }.values.filter { !file(it).exists() }
            if (missingBinaries.isNotEmpty()) {
                error("Missing native binaries (run `gradle buildBlood` first): ${missingBinaries.joinToString(", ")}")
            }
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
        // A green compose up does not prove the gateway serves the new bundle;
        // compare served assets against the local dist before calling it done.
        if (shouldVerifyDeploy(deployTokens().toSet())) {
            val failures = verifyDeployed()
            if (failures.isNotEmpty()) {
                error("post-deploy verification failed:\n" + failures.joinToString("\n") { "- $it" })
            }
        }
    }
}
