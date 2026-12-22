package workbench

import java.io.ByteArrayInputStream
import java.io.InputStream
import java.io.OutputStream
import java.util.concurrent.TimeUnit
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class ProcessSupportTest {
    @Test
    fun timeoutReportsTheSharedTimeoutExitCode() {
        val process = FakeProcess(exitsOnTimeout = false, output = "")
        val (returned, failure) = startAndWait(timeoutMillis = 1) { process }
        assertEquals(process, returned)
        assertEquals(PROCESS_TIMEOUT_EXIT, failure?.first)
        assertTrue(failure?.second?.contains("timed out") == true, "timeout detail names the cause")
        assertTrue(process.forciblyDestroyed, "timed out process is killed")
    }

    @Test
    fun timeoutKeepsTheChildsPartialOutput() {
        val process = FakeProcess(exitsOnTimeout = false, output = "partial-output\n")
        val (code, output) = runCaptured(timeoutMillis = 1) { process }
        assertEquals(PROCESS_TIMEOUT_EXIT, code)
        assertTrue(output.contains("partial-output"), "partial output survives the kill, got: $output")
    }
}

private class FakeProcess(private val exitsOnTimeout: Boolean, output: String) : Process() {
    var forciblyDestroyed: Boolean = false
        private set
    private val input = ByteArrayInputStream(output.toByteArray())
    private var exitCode: Int? = null

    override fun getOutputStream(): OutputStream = OutputStream.nullOutputStream()
    override fun getInputStream(): InputStream = input
    override fun getErrorStream(): InputStream = InputStream.nullInputStream()
    override fun waitFor(): Int = 0
    override fun exitValue(): Int = exitCode ?: 0
    override fun destroy() {
        exitCode = -1
    }
    override fun destroyForcibly(): Process {
        forciblyDestroyed = true
        exitCode = -1
        return this
    }

    override fun waitFor(timeout: Long, unit: TimeUnit): Boolean {
        if (exitsOnTimeout) {
            exitCode = 0
            return true
        }
        return false
    }
}
