package workbench

import java.io.File
import java.nio.file.FileSystems
import java.nio.file.Files
import java.nio.file.StandardCopyOption
import java.nio.file.attribute.PosixFilePermissions
import java.util.concurrent.TimeUnit

/*
 * SSH tunnel to the remote Docker engine for deploys, ported from the deleted
 * deploy/tunnel.sh. The deploy preflight calls runTunnel in-process; the
 * `tunnel` Gradle task exposes the same up/down/status actions to operators.
 * Reads the VPN endpoint from the ops-scripts VPN .env with env overrides,
 * clears stale listeners on the local Docker port, starts ssh with the store
 * and Postgres loopback forwards, and retries three times before failing.
 */

private const val DEFAULT_VPN_CONFIG = "/mnt/c/Users/tony/projects/ops-scripts/sites/vpn/.env"
private const val DEFAULT_USER = "tony"
private const val DEFAULT_SSH_PORT = "22"
private const val DEFAULT_KEY = "\$HOME/.ssh/id_ed25519"
private const val DEFAULT_LOCAL_PORT = 2375
private const val DEFAULT_REMOTE_SOCK = "/var/run/docker.sock"

/** Remote store forward local port; distinct from the local SeaweedFS port (9000) so both can run. */
private const val DEFAULT_STORE_LOCAL = 19000
private const val DEFAULT_STORE_REMOTE = 9000
private const val DEFAULT_PG_LOCAL = 15432
private const val DEFAULT_PG_REMOTE = 15432
private const val TUNNEL_ATTEMPTS = 3
private const val TUNNEL_SETTLE_MS = 4000L
private const val CLEAR_SETTLE_MS = 1000L
private const val PORT_CONNECT_TIMEOUT_MS = 800
private const val USAGE = "usage: ./gradlew tunnel -Paction=up|down|status"

internal data class TunnelConfig(val host: String, val user: String, val port: Int, val keyPath: String)

internal data class TunnelPorts(
    val local: Int,
    val remoteSock: String,
    val storeLocal: Int,
    val storeRemote: Int,
    val pgLocal: Int,
    val pgRemote: Int,
)

internal data class ForwardPlan(
    val args: List<String>,
    val storeForwarded: Boolean,
    val pgForwarded: Boolean,
    val notes: List<String>,
)

internal interface TunnelProcessHandle {
    val pid: Long
    fun destroy()
    fun waitFor()
}

internal class TunnelDeps(
    val config: TunnelConfig,
    val ports: TunnelPorts,
    val isListening: (Int) -> Boolean,
    val clearPort: (Int) -> Unit,
    val startProcess: (List<String>) -> TunnelProcessHandle,
    val sleep: (Long) -> Unit,
    val out: (String) -> Unit,
    val err: (String) -> Unit,
)

internal fun isWindowsHost(): Boolean = System.getProperty("os.name").orEmpty().lowercase().contains("windows")

internal fun parseEnvValues(text: String): Map<String, String> {
    val values = LinkedHashMap<String, String>()
    for (raw in text.lineSequence()) {
        val line = raw.trimEnd('\r')
        if (line.isEmpty() || line.startsWith("#")) continue
        val separator = line.indexOf('=')
        if (separator <= 0) continue
        values[line.substring(0, separator)] = line.substring(separator + 1)
    }
    return values
}

private const val WSL_C_PREFIX = "/mnt/c/"

private val WSL_PATH = Regex("^/mnt/([A-Za-z])/(.*)$")
private val WINDOWS_PATH = Regex("^([A-Za-z]):[\\\\/](.*)$")

private fun windowsPathToWsl(raw: String): String {
    val match = WINDOWS_PATH.matchEntire(raw) ?: return raw
    val drive = match.groupValues[1].lowercase()
    val rest = match.groupValues[2].replace('\\', '/')
    return "/mnt/$drive/$rest"
}

internal fun pathForHost(raw: String, windows: Boolean): String {
    if (!windows) return windowsPathToWsl(raw)
    val match = WSL_PATH.matchEntire(raw) ?: return raw
    val drive = match.groupValues[1].uppercase()
    val rest = match.groupValues[2].replace('/', '\\')
    return "$drive:\\$rest"
}

private fun expandHome(raw: String, home: String): String = when {
    raw == "\$HOME" || raw == "~" -> home
    raw.startsWith("\$HOME/") -> home + raw.removePrefix("\$HOME")
    raw.startsWith("~/") -> home + raw.removePrefix("~")
    raw.startsWith("\$HOME\\") -> home + raw.removePrefix("\$HOME")
    raw.startsWith("~\\") -> home + raw.removePrefix("~")
    else -> raw
}

private fun copyKeyWithPrivateMode(source: File, target: File) {
    target.parentFile?.mkdirs()
    try {
        Files.copy(source.toPath(), target.toPath(), StandardCopyOption.REPLACE_EXISTING)
        if (FileSystems.getDefault().supportedFileAttributeViews().contains("posix")) {
            Files.setPosixFilePermissions(target.toPath(), PosixFilePermissions.fromString("rw-------"))
        }
    } catch (error: java.io.IOException) {
        throw IllegalStateException("failed to copy SSH key to $target: ${error.message}", error)
    }
}

/** WSL cannot keep private-key permissions on /mnt/c, so copy those keys to ~/.ssh. */
internal fun prepareTunnelKey(
    keyPath: String,
    home: String,
    windows: Boolean,
    copyKey: (File, File) -> Unit = ::copyKeyWithPrivateMode,
): String {
    if (windows || !keyPath.startsWith(WSL_C_PREFIX)) return keyPath
    val source = File(keyPath)
    val target = File(File(home, ".ssh"), source.name)
    copyKey(source, target)
    return target.path
}

private fun envInt(env: Map<String, String>, key: String, default: Int): Int =
    env[key]?.trim()?.toIntOrNull() ?: default

internal fun tunnelPortsFrom(env: Map<String, String>): TunnelPorts = TunnelPorts(
    local = envInt(env, "DOCKER_TUNNEL_PORT", DEFAULT_LOCAL_PORT),
    remoteSock = env["REMOTE_DOCKER_SOCK"]?.takeIf { it.isNotEmpty() } ?: DEFAULT_REMOTE_SOCK,
    storeLocal = envInt(env, "STORE_TUNNEL_PORT", DEFAULT_STORE_LOCAL),
    storeRemote = envInt(env, "STORE_REMOTE_PORT", DEFAULT_STORE_REMOTE),
    pgLocal = envInt(env, "PG_TUNNEL_PORT", DEFAULT_PG_LOCAL),
    pgRemote = envInt(env, "PG_REMOTE_PORT", DEFAULT_PG_REMOTE),
)

internal fun resolveTunnelConfig(
    env: Map<String, String>,
    configText: String?,
    windows: Boolean,
    home: String,
): TunnelConfig {
    val file = if (configText == null) emptyMap() else parseEnvValues(configText)
    fun pick(key: String): String? = env[key]?.takeIf { it.isNotEmpty() } ?: file[key]?.takeIf { it.isNotEmpty() }

    val host = pick("VPN_HOST")
        ?: error("VPN_HOST not set (set it inline or point VPN_CONFIG at the vpn .env)")
    val user = pick("VPN_DEPLOY_USER") ?: DEFAULT_USER
    val portText = pick("VPN_DEPLOY_SSH_PORT") ?: DEFAULT_SSH_PORT
    val port = portText.toIntOrNull() ?: error("VPN_DEPLOY_SSH_PORT must be a number: $portText")
    val keyRaw = pick("VPN_DEPLOY_SSH_KEY") ?: DEFAULT_KEY
    val keyPath = pathForHost(expandHome(keyRaw, home), windows)
    return TunnelConfig(host, user, port, keyPath)
}

internal fun resolveTunnelConfigPath(env: Map<String, String>, windows: Boolean, home: String): File {
    val raw = env["VPN_CONFIG"]?.takeIf { it.isNotEmpty() } ?: DEFAULT_VPN_CONFIG
    return File(pathForHost(expandHome(raw, home), windows))
}

internal fun planTunnelForwards(ports: TunnelPorts, isListening: (Int) -> Boolean): ForwardPlan {
    val args = mutableListOf("-L", "${ports.local}:${ports.remoteSock}")
    val notes = mutableListOf<String>()
    var storeForwarded = false
    var pgForwarded = false
    if (isListening(ports.storeLocal)) {
        notes += "local port ${ports.storeLocal} is busy; skipping the store forward"
    } else {
        args += listOf("-L", "127.0.0.1:${ports.storeLocal}:127.0.0.1:${ports.storeRemote}")
        storeForwarded = true
    }
    if (isListening(ports.pgLocal)) {
        notes += "local port ${ports.pgLocal} is busy; skipping the postgres forward"
    } else {
        args += listOf("-L", "127.0.0.1:${ports.pgLocal}:127.0.0.1:${ports.pgRemote}")
        pgForwarded = true
    }
    return ForwardPlan(args, storeForwarded, pgForwarded, notes)
}

internal fun listeningPids(netstat: String, port: Int): List<Int> {
    val pids = mutableListOf<Int>()
    val suffix = ":$port"
    for (raw in netstat.lineSequence()) {
        val tokens = raw.trim().split(Regex("\\s+"))
        if (tokens.size < 5 || tokens[3].uppercase() != "LISTENING") continue
        if (!tokens[1].endsWith(suffix)) continue
        val pid = tokens.last().toIntOrNull() ?: continue
        if (pid !in pids) pids += pid
    }
    return pids
}

private fun clearPortOnWindows(root: File, port: Int) {
    val netstat = runCapture(root, listOf("netstat", "-ano", "-p", "tcp")).stdout
    for (pid in listeningPids(netstat, port)) {
        runCapture(root, listOf("taskkill", "/F", "/PID", pid.toString()))
    }
}

private fun clearPortOnPosix(root: File, port: Int) {
    val fuser = runCapture(root, listOf("fuser", "-k", "$port/tcp"))
    if (fuser.code == 0) return
    val lsof = runCapture(root, listOf("lsof", "-ti", "tcp:$port"))
    if (lsof.code == 0) {
        for (pid in lsof.stdout.lines().map { it.trim() }.filter { it.isNotEmpty() }) {
            runCapture(root, listOf("kill", pid))
        }
        return
    }
    val ss = runCapture(root, listOf("ss", "-tlnp"))
    val pattern = Regex("pid=(\\d+)")
    for (line in ss.stdout.lines()) {
        if (!line.contains(":$port ")) continue
        val pid = pattern.find(line)?.groupValues?.get(1) ?: continue
        runCapture(root, listOf("kill", pid))
    }
}

private fun defaultProcessHandle(process: Process): TunnelProcessHandle = object : TunnelProcessHandle {
    override val pid: Long = process.pid()

    override fun destroy() {
        process.destroyForcibly()
    }

    override fun waitFor() {
        process.waitFor(5, TimeUnit.SECONDS)
    }
}

private fun startBackgroundProcess(argv: List<String>, logDir: File): TunnelProcessHandle {
    logDir.mkdirs()
    val log = File(logDir, "vpn-docker-tunnel-${System.currentTimeMillis()}-${ProcessHandle.current().pid()}.log")
    val builder = ProcessBuilder(argv)
        .redirectInput(ProcessBuilder.Redirect.PIPE)
        .redirectOutput(ProcessBuilder.Redirect.appendTo(log))
        .redirectErrorStream(true)
    val process = builder.start()
    try {
        process.outputStream.close()
    } catch (error: java.io.IOException) {
        process.destroyForcibly()
        throw IllegalStateException("failed to close ssh stdin: ${error.message}", error)
    }
    return defaultProcessHandle(process)
}

private fun defaultTunnelDeps(
    root: File,
    env: Map<String, String>,
    windows: Boolean,
    home: String,
    out: (String) -> Unit,
    err: (String) -> Unit,
): TunnelDeps {
    val configFile = resolveTunnelConfigPath(env, windows, home)
    val configText = if (configFile.isFile) configFile.readText() else null
    val resolved = resolveTunnelConfig(env, configText, windows, home)
    val config = resolved.copy(keyPath = prepareTunnelKey(resolved.keyPath, home, windows))
    val ports = tunnelPortsFrom(env)
    val sleep: (Long) -> Unit = { millis -> Thread.sleep(millis) }
    val listening: (Int) -> Boolean = { port ->
        tcpOpen("127.0.0.1", port, PORT_CONNECT_TIMEOUT_MS) || tcpOpen("::1", port, PORT_CONNECT_TIMEOUT_MS)
    }
    val logDir = File(System.getProperty("java.io.tmpdir"))
    val clear: (Int) -> Unit = { port ->
        if (windows) clearPortOnWindows(root, port) else clearPortOnPosix(root, port)
        sleep(CLEAR_SETTLE_MS)
    }
    return TunnelDeps(config, ports, listening, clear, { argv ->
        startBackgroundProcess(argv, logDir)
    }, sleep, out, err)
}

internal fun runTunnel(action: String, deps: TunnelDeps, requireStore: Boolean = false): Int = when (action) {
    "down" -> {
        deps.clearPort(deps.ports.local)
        deps.out("tunnel on :${deps.ports.local} cleared")
        0
    }

    "status" -> {
        val local = statusLabel(deps.isListening(deps.ports.local))
        deps.out("tunnel on :${deps.ports.local} is $local")
        val store = statusLabel(deps.isListening(deps.ports.storeLocal))
        deps.out("store forward on :${deps.ports.storeLocal} is $store")
        val pg = statusLabel(deps.isListening(deps.ports.pgLocal))
        deps.out("postgres forward on :${deps.ports.pgLocal} is $pg")
        0
    }

    "up" -> runTunnelUp(deps, requireStore)

    else -> {
        deps.err(USAGE)
        2
    }
}

private fun statusLabel(listening: Boolean): String = if (listening) "up" else "down"

private fun tunnelArgs(config: TunnelConfig, forwards: List<String>): List<String> {
    val args = mutableListOf("ssh", "-N")
    args += forwards
    args += listOf("-p", config.port.toString(), "-i", config.keyPath)
    args += listOf("-o", "ConnectTimeout=20", "-o", "ServerAliveInterval=30", "-o", "ServerAliveCountMax=3")
    args += listOf("-o", "ExitOnForwardFailure=yes", "${config.user}@${config.host}")
    return args
}

private fun destroyProcess(process: TunnelProcessHandle) {
    process.destroy()
    process.waitFor()
}

private fun runTunnelUp(deps: TunnelDeps, requireStore: Boolean = false): Int {
    val ports = deps.ports
    val config = deps.config
    deps.clearPort(ports.local)
    val plan = planTunnelForwards(ports, deps.isListening)
    plan.notes.forEach(deps.out)
    for (attempt in 1..TUNNEL_ATTEMPTS) {
        deps.out(
            "tunnel attempt $attempt/$TUNNEL_ATTEMPTS to ${config.user}@${config.host}:${config.port} " +
                "(key ${config.keyPath}) ...",
        )
        val process = try {
            deps.startProcess(tunnelArgs(config, plan.args))
        } catch (error: Exception) {
            deps.err("error: failed to start ssh: ${error.message}")
            null
        }
        if (process != null) {
            deps.sleep(TUNNEL_SETTLE_MS)
            if (deps.isListening(ports.local)) {
                deps.out(
                    "tunnel up (pid ${process.pid}); remote docker engine at tcp://127.0.0.1:${ports.local}",
                )
                if (plan.storeForwarded) {
                    deps.out("  store forwarded: S3_ENDPOINT=http://127.0.0.1:${ports.storeLocal}")
                }
                if (plan.pgForwarded) {
                    deps.out(
                        "  postgres forwarded: POSTGRES_HOST=127.0.0.1 POSTGRES_PORT=${ports.pgLocal}",
                    )
                }
                if (requireStore && !plan.storeForwarded) {
                    deps.err(
                        "error: the object-store forward is required for publishing, " +
                            "but local port ${ports.storeLocal} is busy.",
                    )
                    deps.err(
                        "  Stop whatever holds it (a local SeaweedFS?) " +
                            "or set STORE_TUNNEL_PORT and S3_ENDPOINT to a free port.",
                    )
                    return 1
                }
                return 0
            }
            destroyProcess(process)
        }
        deps.out("  attempt $attempt did not come up; clearing and retrying")
        deps.clearPort(ports.local)
    }
    deps.err("tunnel failed after $TUNNEL_ATTEMPTS attempts; check VPN connectivity to ${config.host}:${config.port}")
    return 1
}

/** Operator entry point used by the Gradle task and deploy preflight. */
internal fun runTunnel(
    root: File,
    action: String = "up",
    env: Map<String, String> = System.getenv(),
    windows: Boolean = isWindowsHost(),
    home: String = env["HOME"]?.takeIf { it.isNotEmpty() } ?: System.getProperty("user.home").orEmpty(),
    out: (String) -> Unit = { println(it) },
    err: (String) -> Unit = { System.err.println(it) },
    requireStore: Boolean = false,
): Int {
    val deps = try {
        defaultTunnelDeps(root, env, windows, home, out, err)
    } catch (error: Exception) {
        err(error.message ?: "tunnel configuration error")
        return 1
    }
    return runTunnel(action, deps, requireStore)
}
