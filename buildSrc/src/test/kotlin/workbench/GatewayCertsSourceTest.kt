package workbench

import java.io.File
import java.nio.file.Files
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

class GatewayCertsSourceTest {
    /** Creates <parent>/<name>/deploy/gateway/certs with the named files inside. */
    private fun checkout(parent: File, name: String, files: List<String>): File {
        val certs = File(parent, "$name/deploy/gateway/certs")
        certs.mkdirs()
        files.forEach { File(certs, it).writeText(it) }
        return certs
    }

    private fun fullCheckout(parent: File, name: String): File =
        checkout(parent, name, listOf("ca.crt", "ca.key", "leaf.crt", "leaf.key"))

    private fun worktree(parent: File): File = File(parent, "webapp-workbench-websub").apply { mkdirs() }

    @Test
    fun siblingMainCheckoutIsTheSource() {
        val parent = Files.createTempDirectory("certs").toFile()
        val mainCerts = fullCheckout(parent, "webapp-workbench")
        assertEquals(mainCerts.canonicalFile, gatewayCertsSource(worktree(parent), null)?.canonicalFile)
    }

    @Test
    fun mainCheckoutItselfHasNoSource() {
        val parent = Files.createTempDirectory("certs").toFile()
        val main = File(parent, "webapp-workbench").apply { mkdirs() }
        fullCheckout(parent, "webapp-workbench")
        assertNull(gatewayCertsSource(main, null))
    }

    @Test
    fun incompleteSourceIsRejected() {
        val parent = Files.createTempDirectory("certs").toFile()
        checkout(parent, "webapp-workbench", listOf("ca.crt"))
        assertNull(gatewayCertsSource(worktree(parent), null))
    }

    @Test
    fun explicitOverrideWins() {
        val parent = Files.createTempDirectory("certs").toFile()
        val override = File(parent, "elsewhere/certs").apply {
            mkdirs()
            listOf("ca.crt", "ca.key", "leaf.crt", "leaf.key").forEach { File(this, it).writeText(it) }
        }
        assertTrue(gatewayCertsSource(worktree(parent), override.path)!!.canonicalPath.contains("elsewhere"))
    }
}
