package workbench

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class ProcessSupportTest {
    private val windows = System.getProperty("os.name").lowercase().contains("windows")

    /** A child that blocks forever, so the timeout is the only way it ends. */
    private fun blockingBuilder(echoFirst: Boolean = false): ProcessBuilder {
        val command = if (windows) {
            listOf(
                "cmd",
                "/c",
                if (echoFirst) "echo $PARTIAL_LINE & ping -n 60 127.0.0.1 >nul" else "ping -n 60 127.0.0.1 >nul",
            )
        } else {
            listOf("sh", "-c", if (echoFirst) "echo $PARTIAL_LINE; exec sleep 60" else "exec sleep 60")
        }
        return ProcessBuilder(command)
    }

    @Test
    fun timeoutReportsTheSharedTimeoutExitCode() {
        val started = System.nanoTime()
        val (process, failure) = startAndWait(blockingBuilder(), TIMEOUT_SECONDS)
        val elapsedMs = (System.nanoTime() - started) / NANOS_PER_MS
        process?.destroyForcibly()
        assertEquals(PROCESS_TIMEOUT_EXIT, failure?.first)
        assertTrue(failure?.second?.contains("timed out") == true, "timeout detail names the cause")
        assertTrue(elapsedMs < MAX_TIMEOUT_WAIT_MS, "timeout returns promptly, took ${elapsedMs}ms")
    }

    @Test
    fun timeoutKeepsTheChildsPartialOutput() {
        val (code, output) = runCaptured(blockingBuilder(echoFirst = true), TIMEOUT_SECONDS)
        assertEquals(PROCESS_TIMEOUT_EXIT, code)
        assertTrue(output.contains(PARTIAL_LINE), "partial output survives the kill, got: $output")
    }

    private companion object {
        const val PARTIAL_LINE = "partial-output"
        const val TIMEOUT_SECONDS = 2L
        const val NANOS_PER_MS = 1_000_000L
        const val MAX_TIMEOUT_WAIT_MS = 30_000L
    }
}
