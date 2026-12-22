package workbench

import org.gradle.api.Project

/*
 * Host process runners shared by deploy/verify/pre-push: inherited-stream
 * runs for operator-visible commands, captured runs for parseable output,
 * and runCapture (concurrent stream draining, optional timeout) for
 * git/tbls/tool invocations. Split out of DeploySupport.kt at the 500-line
 * ceiling; behaviour unchanged.
 */
/**
 * Exit code every process helper reports when the timeout killed the child.
 * Kept distinct from 1 (a start failure or the child's own failure) so callers
 * can name a timeout instead of showing an empty generic error.
 */
internal const val PROCESS_TIMEOUT_EXIT: Int = -1

/** Start and wait for a process; PROCESS_TIMEOUT_EXIT + "timed out" when it outlives the limit. */
fun startAndWait(builder: ProcessBuilder, timeoutSeconds: Long): Pair<Process?, Pair<Int, String>?> = try {
    val process = builder.start()
    val units = java.util.concurrent.TimeUnit.SECONDS
    if (timeoutSeconds > 0 && !process.waitFor(timeoutSeconds, units)) {
        process.destroyForcibly()
        process to (PROCESS_TIMEOUT_EXIT to "timed out")
    } else {
        process to null
    }
} catch (error: java.io.IOException) {
    null to (1 to error.message.orEmpty())
}

/**
 * Stream child output through println. inheritIO() attaches to the Gradle
 * daemon, not the terminal that ran the deploy, so compose looked frozen.
 */
fun runInherited(builder: ProcessBuilder, timeoutSeconds: Long): Pair<Int, String> {
    builder.redirectErrorStream(true)
    val process = try {
        builder.start()
    } catch (error: java.io.IOException) {
        return 1 to error.message.orEmpty()
    }
    process.inputStream.bufferedReader().useLines { lines ->
        lines.forEach { line ->
            println(line)
            System.out.flush()
        }
    }
    if (timeoutSeconds > 0 && process.isAlive) {
        process.destroyForcibly()
        return PROCESS_TIMEOUT_EXIT to "timed out"
    }
    return process.waitFor() to ""
}

/** Captured-output run: waits, reads everything, reports the exit code. */
fun runCaptured(builder: ProcessBuilder, timeoutSeconds: Long): Pair<Int, String> {
    builder.redirectErrorStream(true)
    val (process, failure) = startAndWait(builder, timeoutSeconds)
    if (failure != null) return failure
    val output = process!!.inputStream.bufferedReader().readText()
    return process.waitFor() to output
}

data class ProcResult(val code: Int, val stdout: String, val stderr: String)

/**
 * Run a process with both streams drained concurrently (sequential reads
 * deadlock when a child fills a pipe buffer), bounded by [timeoutSeconds]
 * (0 = unbounded). Returns code -1 on timeout or start failure. This is the
 * one captured-process helper for git/tbls/tool invocations across buildSrc.
 */
internal fun runCapture(
    root: java.io.File?,
    argv: List<String>,
    env: Map<String, String> = emptyMap(),
    timeoutSeconds: Long = 0,
): ProcResult {
    val builder = ProcessBuilder(argv)
    if (root != null) builder.directory(root)
    builder.redirectErrorStream(false)
    if (env.isNotEmpty()) builder.environment().putAll(env)
    val process = try {
        builder.start()
    } catch (error: Exception) {
        return ProcResult(-1, "", error.message.orEmpty())
    }
    var stdoutText = ""
    var stderrText = ""
    val outThread = Thread { stdoutText = process.inputStream.readBytes().decodeToString() }
    val errThread = Thread { stderrText = process.errorStream.readBytes().decodeToString() }
    outThread.start()
    errThread.start()
    val finished = if (timeoutSeconds > 0) {
        process.waitFor(timeoutSeconds, java.util.concurrent.TimeUnit.SECONDS)
    } else {
        process.waitFor()
        true
    }
    if (!finished) {
        process.destroyForcibly()
        return ProcResult(PROCESS_TIMEOUT_EXIT, stdoutText, stderrText)
    }
    outThread.join(5000)
    errThread.join(5000)
    return ProcResult(process.exitValue(), stdoutText, stderrText)
}
fun Project.runProcess(
    command: List<String>,
    env: Map<String, String> = emptyMap(),
    inherit: Boolean = false,
    timeoutSeconds: Long = 0,
): Pair<Int, String> {
    val builder = ProcessBuilder(command).directory(rootDir)
    if (env.isNotEmpty()) builder.environment().putAll(env)
    return if (inherit) {
        runInherited(builder, timeoutSeconds)
    } else {
        runCaptured(builder, timeoutSeconds)
    }
}

/** True when a TCP connection to host:port succeeds within the timeout. */
fun tcpOpen(host: String, port: Int, timeoutMs: Int = 800): Boolean = try {
    java.net.Socket().use { socket ->
        socket.connect(java.net.InetSocketAddress(host, port), timeoutMs)
    }
    true
} catch (_: java.io.IOException) {
    false
}
