package workbench

import org.gradle.api.Project

/*
 * Docker engine selection and compose invocation for `gradle deploy`, plus the
 * boot jar paths the API Dockerfiles copy. Extracted from the root
 * build.gradle.kts unchanged; `Project` extensions stand in for the script's
 * implicit receiver so call sites stay identical.
 */

/** Boot jar paths keyed by compose service (what the API Dockerfiles copy). */
class ApiJars(val paths: Map<String, String>)

val Project.apiJars: ApiJars
    get() = ApiJars(appCatalog.apiJars)

/** Native binary paths keyed by compose service (what the Blood Dockerfile copies). */
class NativeBinaries(val paths: Map<String, String>)

val Project.nativeBinaries: NativeBinaries
    get() = NativeBinaries(appCatalog.nativeBinaries)

val Project.composeFile: String
    get() = appCatalog.composeFile

/** Parse a `tcp://host:port` Docker URL, or null. */
fun parseDockerHost(host: String): Pair<String, Int>? {
    val rest = host.removePrefix("tcp://")
    val parts = rest.split(":")
    val port = if (host.startsWith("tcp://") && parts.size == 2) parts[1].toIntOrNull() else null
    return if (port == null) null else parts[0] to port
}

/** Wanted engine from flags/DEPLOY_TARGET, validated. */
fun Project.wantedEngine(): String {
    val wanted = when {
        deployHas("local") -> "local"
        deployHas("remote") -> "remote"
        else -> (System.getenv("DEPLOY_TARGET") ?: "auto").lowercase()
    }
    if (wanted !in setOf("local", "remote", "auto")) {
        error("DEPLOY_TARGET must be auto, local, or remote (got ${System.getenv("DEPLOY_TARGET")}).")
    }
    return wanted
}

/** True when the candidate host answers `docker info` (TCP probe first). */
fun Project.dockerAnswers(host: String): Boolean {
    parseDockerHost(host)?.let { (hostname, port) ->
        if (!tcpOpen(hostname, port)) return false
    }
    val probeEnv = mapOf("DOCKER_HOST" to host, "DOCKER_CONTEXT" to "")
    return runProcess(
        listOf("docker", "info", "--format", "{{.ServerVersion}}"),
        env = probeEnv,
        timeoutSeconds = 4,
    ).first == 0
}

/** The tunneled remote engine, validated. */
fun Project.requireRemote(host: String): String {
    parseDockerHost(host)?.let { (hostname, port) ->
        if (!tcpOpen(hostname, port)) {
            error("Remote Docker tunnel is not listening at $host. Start the SSH tunnel and retry.")
        }
    }
    if (!dockerAnswers(host)) {
        error("Remote Docker at $host did not answer. Is the tunneled daemon running without TLS?")
    }
    return host
}

/** Auto mode: DOCKER_HOST when set, then the tunnel, then local. */
fun Project.autoEngine(existing: String, tunnel: String): String = when {
    existing.isNotEmpty() && dockerAnswers(existing) -> existing

    dockerAnswers(tunnel) -> tunnel

    dockerAnswers("") -> ""

    else -> error(
        "No Docker engine is reachable. Start the SSH tunnel to the remote daemon " +
            "($tunnel) or start local Docker.",
    )
}

/** Engine pick: local/remote/DEPLOY_TARGET, DOCKER_HOST, tunnel, local. */
fun Project.resolveDockerHost(): String? {
    val existing = System.getenv("DOCKER_HOST") ?: ""
    val tunnel = System.getenv("DOCKER_TUNNEL") ?: "tcp://127.0.0.1:2375"
    return when (wantedEngine()) {
        "local" -> {
            if (!dockerAnswers("")) {
                error("Local Docker is not reachable. Start Rancher Desktop / Docker Desktop and retry.")
            }
            ""
        }

        "remote" -> requireRemote(existing.ifEmpty { tunnel })

        else -> autoEngine(existing, tunnel)
    }
}

fun Project.composeArgsFor(services: List<String>): List<String> = composePhasesFor(services).single()

/**
 * The compose phases for a deploy. A selected deploy runs in two phases:
 * `build` only the named services, then `up --no-build` them (their
 * dependencies start from already-built images). One combined
 * `up --build` would build the whole dependency closure — the gateway
 * depends_on every API, so selecting the gateway alone needed every jar.
 * Unselected deploys, `no-build`, `down`, `status`, and `build-only`
 * keep the single-phase shapes. Passthrough extras ride the final phase.
 */
fun Project.composePhasesFor(services: List<String>): List<List<String>> {
    val action = when {
        deployHas("down") -> "down"
        deployHas("status") -> "status"
        deployHas("build-only") -> "build-only"
        else -> "up"
    }
    return composePhases(services, deployPassthrough(), action, deployHas("no-build"))
}

/** Pure phase split for [composePhasesFor]; see its documentation. */
internal fun composePhases(
    services: List<String>,
    extras: List<String>,
    action: String,
    noBuild: Boolean,
): List<List<String>> {
    val up = mutableListOf("up", "-d")
    if (!noBuild) up.add("--build")
    // A compose service removed from the file otherwise leaves its container
    // running as an orphan: `up` never touches services the file no longer
    // names (this is how calendar-sync's old UI container outlived its
    // removal). --remove-orphans prunes them in the same step.
    up.add("--remove-orphans")
    val single = when (action) {
        "down" -> listOf("down")
        "status" -> listOf("ps") + services
        "build-only" -> listOf("build") + services
        else -> up + services
    }
    val twoPhase = action == "up" && !noBuild && services.isNotEmpty()
    if (!twoPhase) return listOf(single + extras)
    val (buildExtras, upExtras) = partitionPassthrough(extras)
    return listOf(
        listOf("build") + services + buildExtras,
        listOf("up", "-d", "--no-build", "--remove-orphans") + services + upExtras,
    )
}

/**
 * Add the gateway to a deploy when its baked inputs changed (rendered config
 * or certs). App-scoped deploys otherwise never rebuild it, and a stale
 * rendered config keeps serving in prod with no error anywhere.
 */
fun servicesWithStaleGateway(services: List<String>, gatewayStale: Boolean): List<String> {
    // An empty list means the whole stack (single-phase up --build), which
    // already builds the gateway; narrowing it would skip every other service.
    val selected = if (gatewayStale && services.isNotEmpty() && "gateway" !in services) {
        services + "gateway"
    } else {
        services
    }
    return selected
}

/**
 * Split passthrough extras for the two-phase deploy: build-only flags
 * (--no-cache, --pull, --build-arg) ride the build phase, everything else
 * rides up. Sending a build flag to up --no-build makes compose reject
 * the whole deploy.
 */
internal fun partitionPassthrough(extras: List<String>): Pair<List<String>, List<String>> {
    val buildFlags = extras.filter { extra ->
        extra == "--no-cache" || extra == "--pull" ||
            extra == "--build-arg" || extra.startsWith("--build-arg=")
    }
    val upFlags = extras - buildFlags.toSet()
    return buildFlags to upFlags
}

/**
 * Direct depends_on entries of one service in compose YAML text.
 *
 * Line scan scoped to this repo compose shape: service names at four
 * spaces, depends_on at eight, short-syntax list items at twelve.
 * Long-syntax depends_on (maps with condition) is not used in this file;
 * if it ever is, this returns what it can see and the deploy still works,
 * just without the missing-image expansion.
 */
internal fun composeDependencies(text: String, service: String): Set<String> {
    val lines = text.lineSequence().toList()
    val start = lines.indexOfFirst { it == "    $service:" }
    if (start < 0) return emptySet()
    val deps = mutableSetOf<String>()
    var inDependsOn = false
    for (index in start + 1 until lines.size) {
        val line = lines[index]
        if (line.isNotBlank() && !line.startsWith("        ")) break
        val trimmed = line.trim()
        if (trimmed == "depends_on:") {
            inDependsOn = true
            continue
        }
        if (inDependsOn) {
            if (trimmed.startsWith("- ")) {
                deps.add(trimmed.removePrefix("- ").trim())
            } else if (trimmed.isNotEmpty() && !trimmed.startsWith("-")) {
                inDependsOn = false
            }
        }
    }
    return deps
}

/**
 * Services in compose YAML text that carry a build section. Image-only
 * services (gitea) are excluded: the missing-image expansion must never
 * try to build them.
 */
fun composeBuildableServices(text: String): Set<String> {
    val buildable = mutableSetOf<String>()
    var current: String? = null
    for (line in text.lineSequence()) {
        val serviceHeader = Regex("^    (\\S[^:]*):$").matchEntire(line)
        if (serviceHeader != null) {
            current = serviceHeader.groupValues[1]
            continue
        }
        if (current != null && line.startsWith("        build:")) {
            buildable.add(current)
        }
    }
    return buildable
}

/** Transitive depends_on closure of [roots] in compose YAML text. */
fun dependencyClosure(text: String, roots: List<String>): Set<String> {
    val seen = mutableSetOf<String>()
    val queue = ArrayDeque(roots)
    val queued = roots.toMutableSet()
    while (queue.isNotEmpty()) {
        val next = queue.removeFirst()
        for (dep in composeDependencies(text, next)) {
            if (queued.add(dep)) {
                seen.add(dep)
                queue.add(dep)
            }
        }
    }
    return seen
}

/** `--progress` is global. `up --progress` is an unknown flag on Compose v5. */
fun Project.composeLine(compose: List<String>, args: List<String>): List<String> {
    val builds = args.firstOrNull() == "build" || "--build" in args
    val already = args.any { it == "--progress" || it.startsWith("--progress=") }
    val progress = if (builds && !already) listOf("--progress", "plain") else emptyList()
    return compose + progress + listOf("-f", composeFile) + args
}

fun Project.composeCommand(): List<String> {
    if (runProcess(listOf("docker", "compose", "version")).first == 0) {
        return listOf("docker", "compose")
    }
    if (runProcess(listOf("docker-compose", "version")).first == 0) {
        return listOf("docker-compose")
    }
    error("Neither `docker compose` nor `docker-compose` is available on PATH.")
}
