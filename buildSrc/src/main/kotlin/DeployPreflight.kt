package workbench

import org.gradle.api.Project

/*
 * Tunnel preflight for `gradle deploy`: when a deploy targets the remote
 * engine, probe the SSH tunnel (and the object-store forward, when this run
 * publishes) and heal a dead one with `deploy/tunnel.sh up` before any build.
 * This is the part of the old deploy.py wrapper that Gradle could not do at
 * execution time, because by then the build had already run. A dead tunnel
 * stops here, never halfway through a build or on the wrong engine.
 */

private const val PROBE_TIMEOUT_MS = 2000
private const val TUNNEL_UP_TIMEOUT_SECONDS = 120L
private const val TUNNEL_DEFAULT = "tcp://127.0.0.1:2375"

internal fun splitEndpoint(value: String, defaultPort: Int): Pair<String, Int> {
    val rest = listOf("tcp://", "http://", "https://")
        .firstOrNull { value.startsWith(it) }
        ?.let { value.removePrefix(it) }
        ?: value
    val host = rest.substringBefore(":")
    val port = rest.substringAfter(":", "").toIntOrNull()
    return (host.ifEmpty { "127.0.0.1" }) to (port ?: defaultPort)
}

internal fun isLoopback(host: String): Boolean = host in setOf("localhost", "127.0.0.1", "::1")

/** Host-side Postgres endpoint for schema generation (loopback published port by default). */
internal fun pgForwardEndpoint(seedEnv: Map<String, String>): Pair<String, Int> {
    val host = seedEnv["POSTGRES_HOST"]?.trim()?.takeIf { it.isNotEmpty() } ?: "127.0.0.1"
    val port = (seedEnv["POSTGRES_PORT"] ?: seedEnv["POSTGRES_HOST_PORT"])
        ?.trim()?.toIntOrNull() ?: 15432
    return host to port
}

/** Host-side store endpoint, or null when blank (real AWS needs no forward). */
internal fun storeEndpointFrom(endpoint: String?): Pair<String, Int>? {
    if (endpoint.isNullOrEmpty()) return null
    val defaultPort = if (endpoint.startsWith("https://")) 443 else 80
    return splitEndpoint(endpoint, defaultPort)
}

internal fun wantsRemote(tokens: Set<String>, dockerHost: String, deployTarget: String?): Boolean {
    if ("local" in tokens || dockerHost.isNotEmpty()) return false
    return (deployTarget ?: "auto").lowercase() != "local"
}

internal fun wantsPublish(tokens: Set<String>): Boolean = listOf("down", "status", "build-only").none { it in tokens }

/** Probe host:port; when closed, heal once and re-probe. */
internal fun ensureOpen(
    name: String,
    host: String,
    port: Int,
    probe: (String, Int) -> Boolean,
    heal: () -> Boolean,
): Boolean {
    if (probe(host, port)) return true
    println("==> $name at $host:$port is down; starting the tunnel ...")
    return heal() && probe(host, port)
}

internal fun endpointOnPath(name: String): String? {
    val path = System.getenv("PATH") ?: return null
    // On Windows, PATHEXT decides: the extensionless POSIX shim many npm
    // installs drop next to the .cmd one cannot be launched by CreateProcess.
    val windows = System.getProperty("os.name")?.lowercase()?.contains("windows") == true
    val candidates = if (windows) {
        val exts = (System.getenv("PATHEXT") ?: ".COM;.EXE;.BAT;.CMD")
            .split(';')
            .map { it.lowercase() }
            .filter { it.isNotEmpty() }
        exts.map { name + it } + name
    } else {
        listOf(name, "$name.exe", "$name.bat", "$name.cmd")
    }
    return path.split(java.io.File.pathSeparator)
        .filter { it.isNotEmpty() }
        .firstNotNullOfOrNull { dir -> candidates.firstOrNull { java.io.File(dir, it).isFile } }
}

private fun Project.tunnelEndpoint(): Pair<String, Int> =
    splitEndpoint(System.getenv("DOCKER_TUNNEL") ?: TUNNEL_DEFAULT, 2375)

private fun findBash(): String? = endpointOnPath("bash")
    ?: listOf(
        "C:/Program Files/Git/bin/bash.exe",
        "C:/Program Files/Git/usr/bin/bash.exe",
        (System.getenv("LOCALAPPDATA") ?: "") + "/Programs/Git/bin/bash.exe",
        (System.getenv("LOCALAPPDATA") ?: "") + "/Programs/Git/usr/bin/bash.exe",
    ).firstOrNull { java.io.File(it).isFile }

private fun Project.tunnelUp(): Boolean {
    val bash = findBash()
    if (bash == null) {
        System.err.println("error: cannot start the tunnel: no `bash` on PATH (git-bash or WSL).")
        return false
    }
    // Forward slashes, always: the callee is bash, and a Windows backslash
    // path does not survive MSYS argument parsing.
    val (code, output) = runProcess(listOf(bash, "deploy/tunnel.sh", "up"), timeoutSeconds = TUNNEL_UP_TIMEOUT_SECONDS)
    if (code != 0) {
        val tail = output.trim().lines().takeLast(4).joinToString("\n")
        System.err.println("error: tunnel.sh up exited $code:\n$tail")
    }
    val (host, port) = tunnelEndpoint()
    return tcpOpen(host, port, PROBE_TIMEOUT_MS)
}

/** Project-side preflight: heal the tunnel/store forward, or fail with the fix. */
fun Project.deployPreflight() {
    val tokens = deployTokens().toSet()
    if (!wantsRemote(tokens, System.getenv("DOCKER_HOST") ?: "", System.getenv("DEPLOY_TARGET"))) return
    val probe = { host: String, port: Int -> tcpOpen(host, port, PROBE_TIMEOUT_MS) }
    val heal = { tunnelUp() }
    val (host, port) = tunnelEndpoint()
    if (!ensureOpen("remote Docker tunnel", host, port, probe, heal)) {
        error(
            "remote Docker tunnel is down and could not be started. " +
                "Bring it up (bash deploy/tunnel.sh up from WSL or git-bash), " +
                "or pass local to deploy locally.",
        )
    }
    if (wantsPublish(tokens)) {
        val seedEnv = gatewayEnv()
        val pg = pgForwardEndpoint(seedEnv)
        if (!ensureOpen("Postgres forward", pg.first, pg.second, probe, heal)) {
            error(
                "Postgres forward is down and could not be started. " +
                    "Post-deploy schema generation needs Postgres reachable from this host.",
            )
        }
        val store = storeEndpointFrom(seedEnv["S3_ENDPOINT"])
        if (store != null && !ensureOpen("object-store forward", store.first, store.second, probe, heal)) {
            error(
                "object-store forward is down and could not be started. " +
                    "The publish step needs S3_ENDPOINT reachable from this host.",
            )
        }
    }
}
