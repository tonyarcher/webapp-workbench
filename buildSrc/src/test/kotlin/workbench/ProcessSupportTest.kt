package workbench

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class ProcessSupportTest {
    private val windows = System.getProperty("os.name").lowercase().contains("windows")

    /** A child that blocks on stdin, so the timeout is the only way it ends. */
    private fun blockingBuilder(): ProcessBuilder {
        val command = if (windows) listOf("cmd", "/c", "pause") else listOf("sh", "-c", "read line")
        return ProcessBuilder(command).redirectInput(ProcessBuilder.Redirect.PIPE)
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

    private companion object {
        const val TIMEOUT_SECONDS = 1L
        const val NANOS_PER_MS = 1_000_000L
        const val MAX_TIMEOUT_WAIT_MS = 30_000L
    }
}
