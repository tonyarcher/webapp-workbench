package workbench

import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue

class TunnelTest {
    private val config = TunnelConfig("vpn.example", "tony", 22, "/home/tony/.ssh/id")

    private fun ports(local: Int = 2375, storeLocal: Int = 9000, pgLocal: Int = 15432): TunnelPorts =
        TunnelPorts(local, "/var/run/docker.sock", storeLocal, 9000, pgLocal, 15432)

    private class FakeProcess(override val pid: Long) : TunnelProcessHandle {
        var destroyed = false
        var waited = false

        override fun destroy() {
            destroyed = true
        }

        override fun waitFor() {
            waited = true
        }
    }

    private class Recorder {
        val out = mutableListOf<String>()
        val err = mutableListOf<String>()
        val cleared = mutableListOf<Int>()
        val sleeps = mutableListOf<Long>()
    }

    @Test
    fun parsesEnvValuesAndIgnoresCommentsAndBlankLines() {
        val values = parseEnvValues("# comment\nVPN_HOST=vpn.example\nVPN_DEPLOY_SSH_KEY=a=b+c\n\nbad\n")
        assertEquals(mapOf("VPN_HOST" to "vpn.example", "VPN_DEPLOY_SSH_KEY" to "a=b+c"), values)
    }

    @Test
    fun convertsPathsForBothHostFamilies() {
        assertEquals("C:\\Users\\tony\\vpn.env", pathForHost("/mnt/c/Users/tony/vpn.env", true))
        assertEquals("/home/tony/vpn.env", pathForHost("/home/tony/vpn.env", true))
        assertEquals("/mnt/c/Users/tony/vpn.env", pathForHost("C:\\Users\\tony\\vpn.env", false))
        assertEquals("/mnt/c/Users/tony/vpn.env", pathForHost("c:/Users/tony/vpn.env", false))
        assertEquals("/home/tony/.ssh/id", pathForHost("/home/tony/.ssh/id", false))
    }

    @Test
    fun copiesWslKeysToPrivateHomePathAndLeavesOtherPlacesAlone() {
        val copied = mutableListOf<Pair<String, String>>()
        val result = prepareTunnelKey("/mnt/c/keys/id_ed25519", "/home/tony", windows = false) { source, target ->
            copied += source.path to target.path
        }
        assertEquals(File("/home/tony/.ssh/id_ed25519").path, result)
        assertEquals(listOf(File("/mnt/c/keys/id_ed25519").path to File("/home/tony/.ssh/id_ed25519").path), copied)
        assertEquals(
            "/home/tony/.ssh/id",
            prepareTunnelKey("/home/tony/.ssh/id", "/home/tony", windows = false),
        )
        assertEquals(
            "/mnt/c/keys/id",
            prepareTunnelKey("/mnt/c/keys/id", "C:\\Users\\tony", windows = true),
        )
    }

    @Test
    fun resolvesConfigWithEnvPrecedenceDefaultsAndWindowsPaths() {
        val resolved = resolveTunnelConfig(
            env = mapOf("VPN_HOST" to "inline.example", "HOME" to "C:\\Users\\tony"),
            configText = "VPN_HOST=file.example\nVPN_DEPLOY_USER=alice\nVPN_DEPLOY_SSH_PORT=2222\n" +
                "VPN_DEPLOY_SSH_KEY=/mnt/c/keys/id_ed25519\n",
            windows = true,
            home = "C:\\Users\\tony",
        )
        assertEquals(TunnelConfig("inline.example", "alice", 2222, "C:\\keys\\id_ed25519"), resolved)
        val defaults = resolveTunnelConfig(mapOf("VPN_HOST" to "h"), null, windows = false, home = "/home/t")
        assertEquals(TunnelConfig("h", "tony", 22, "/home/t/.ssh/id_ed25519"), defaults)
        assertFailsWith<IllegalStateException> { resolveTunnelConfig(emptyMap(), null, true, "C:\\Users\\t") }
        assertFailsWith<IllegalStateException> {
            resolveTunnelConfig(mapOf("VPN_HOST" to "h", "VPN_DEPLOY_SSH_PORT" to "nope"), null, true, "h")
        }
    }

    @Test
    fun resolvesConfigPathFromWslDefaultAndOverride() {
        val home = "C:\\Users\\tony"
        assertEquals(
            File("C:\\Users\\tony\\projects\\ops-scripts\\sites\\vpn\\.env"),
            resolveTunnelConfigPath(emptyMap(), windows = true, home = home),
        )
        assertEquals(
            File("C:\\custom\\vpn.env"),
            resolveTunnelConfigPath(mapOf("VPN_CONFIG" to "/mnt/c/custom/vpn.env"), windows = true, home = home),
        )
    }

    @Test
    fun defaultStoreTunnelPortAvoidsTheLocalStorePort() {
        val defaults = tunnelPortsFrom(emptyMap())
        assertEquals(19000, defaults.storeLocal)
        assertEquals(9000, defaults.storeRemote)
    }

    @Test
    fun plansForwardsAndSkipsBusyPorts() {
        val open = planTunnelForwards(ports()) { false }
        assertEquals(
            listOf(
                "-L",
                "2375:/var/run/docker.sock",
                "-L",
                "127.0.0.1:9000:127.0.0.1:9000",
                "-L",
                "127.0.0.1:15432:127.0.0.1:15432",
            ),
            open.args,
        )
        assertTrue(open.storeForwarded)
        assertTrue(open.pgForwarded)
        assertTrue(open.notes.isEmpty())

        val busy = planTunnelForwards(ports()) { it == 9000 || it == 15432 }
        assertEquals(listOf("-L", "2375:/var/run/docker.sock"), busy.args)
        assertEquals(2, busy.notes.size)
    }

    @Test
    fun upFailsLoudlyWhenTheStoreForwardIsRequiredButBusy() {
        val recorder = Recorder()
        val started = mutableListOf<List<String>>()
        var dockerTunnelUp = false
        val code = runTunnel(
            "up",
            TunnelDeps(
                config = config,
                ports = ports(),
                isListening = { port ->
                    if (port == ports().local) dockerTunnelUp else port == ports().storeLocal
                },
                clearPort = {},
                startProcess = { args ->
                    started += args
                    dockerTunnelUp = true
                    FakeProcess(42)
                },
                sleep = {},
                out = { recorder.out += it },
                err = { recorder.err += it },
            ),
            requireStore = true,
        )
        assertEquals(1, code)
        assertTrue(recorder.err.any { it.contains("object-store forward is required") })
        // Docker-tunnel recovery still starts ssh; only the publish is refused.
        assertEquals(1, started.size)
    }

    @Test
    fun parsesListeningPidsFromNetstat() {
        val netstat = """
              TCP    127.0.0.1:2375         0.0.0.0:0              LISTENING       111
              TCP    127.0.0.1:23750        0.0.0.0:0              LISTENING       222
              TCP    0.0.0.0:2375           0.0.0.0:0              ESTABLISHED     333
              TCP    [::]:2375              [::]:0                 LISTENING       444
              TCP    127.0.0.1:2375         0.0.0.0:0              LISTENING       111
        """.trimIndent()
        assertEquals(listOf(111, 444), listeningPids(netstat, 2375))
    }

    @Test
    fun downClearsPortAndReports() {
        val recorder = Recorder()
        val code = runTunnel(
            "down",
            TunnelDeps(
                config,
                ports(),
                { false },
                { recorder.cleared += it },
                { FakeProcess(1) },
                { recorder.sleeps += it },
                { recorder.out += it },
                { recorder.err += it },
            ),
        )
        assertEquals(0, code)
        assertEquals(listOf(2375), recorder.cleared)
        assertEquals(listOf("tunnel on :2375 cleared"), recorder.out)
    }

    @Test
    fun statusReportsAllThreeForwards() {
        val recorder = Recorder()
        val code = runTunnel(
            "status",
            TunnelDeps(
                config,
                ports(),
                { it == 2375 || it == 15432 },
                {},
                { FakeProcess(1) },
                {},
                { recorder.out += it },
                { recorder.err += it },
            ),
        )
        assertEquals(0, code)
        assertEquals(
            listOf(
                "tunnel on :2375 is up",
                "store forward on :9000 is down",
                "postgres forward on :15432 is up",
            ),
            recorder.out,
        )
    }

    @Test
    fun upStartsOnceAndReportsForwardedMessages() {
        val recorder = Recorder()
        var listeningNow = false
        val process = FakeProcess(42)
        val started = mutableListOf<List<String>>()
        val code = runTunnel(
            "up",
            TunnelDeps(
                config = config,
                ports = ports(),
                isListening = { port ->
                    if (port == 2375) listeningNow else false
                },
                clearPort = { recorder.cleared += it },
                startProcess = { args ->
                    started += args
                    listeningNow = true
                    process
                },
                sleep = { recorder.sleeps += it },
                out = { recorder.out += it },
                err = { recorder.err += it },
            ),
        )
        assertEquals(0, code)
        assertEquals(1, started.size)
        assertEquals(
            listOf(
                "ssh", "-N", "-L", "2375:/var/run/docker.sock",
                "-L", "127.0.0.1:9000:127.0.0.1:9000",
                "-L", "127.0.0.1:15432:127.0.0.1:15432",
                "-p", "22", "-i", "/home/tony/.ssh/id",
                "-o", "ConnectTimeout=20", "-o", "ServerAliveInterval=30", "-o", "ServerAliveCountMax=3",
                "-o", "ExitOnForwardFailure=yes", "tony@vpn.example",
            ),
            started.single(),
        )
        assertTrue(recorder.out.any { it.startsWith("tunnel up (pid 42);") })
        assertTrue(recorder.out.contains("  store forwarded: S3_ENDPOINT=http://127.0.0.1:9000"))
        assertTrue(recorder.out.contains("  postgres forwarded: POSTGRES_HOST=127.0.0.1 POSTGRES_PORT=15432"))
        assertEquals(listOf(4000L), recorder.sleeps)
        assertTrue(!process.destroyed)
    }

    @Test
    fun upRetriesThreeTimesThenFails() {
        val recorder = Recorder()
        val processes = mutableListOf<FakeProcess>()
        var nextPid = 100L
        val code = runTunnel(
            "up",
            TunnelDeps(
                config,
                ports(),
                { false },
                { recorder.cleared += it },
                {
                    val process = FakeProcess(nextPid++)
                    processes += process
                    process
                },
                { recorder.sleeps += it },
                { recorder.out += it },
                { recorder.err += it },
            ),
        )
        assertEquals(1, code)
        assertEquals(3, processes.size)
        assertTrue(processes.all { it.destroyed && it.waited })
        assertEquals(4, recorder.cleared.size) // initial clear + one after each failed attempt
        assertEquals("tunnel failed after 3 attempts; check VPN connectivity to vpn.example:22", recorder.err.single())
    }

    @Test
    fun upReportsSshStartFailureAndInvalidActionShowsUsage() {
        val recorder = Recorder()
        val code = runTunnel(
            "up",
            TunnelDeps(
                config,
                ports(),
                { false },
                { recorder.cleared += it },
                { error("no ssh") },
                { recorder.sleeps += it },
                { recorder.out += it },
                { recorder.err += it },
            ),
        )
        assertEquals(1, code)
        assertTrue(recorder.err.any { it == "error: failed to start ssh: no ssh" })

        val bad = Recorder()
        val badCode = runTunnel(
            "bogus",
            TunnelDeps(
                config,
                ports(),
                { false },
                {},
                { FakeProcess(1) },
                {},
                { bad.out += it },
                { bad.err += it },
            ),
        )
        assertEquals(2, badCode)
        assertEquals(listOf("usage: ./gradlew tunnel -Paction=up|down|status"), bad.err)
    }
}
