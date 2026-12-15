package workbench

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class DeployPreflightVerifyTest {
    @Test
    fun splitEndpointParsesSchemesAndDefaults() {
        assertEquals("127.0.0.1" to 2375, splitEndpoint("tcp://127.0.0.1:2375", 9000))
        assertEquals("127.0.0.1" to 9000, splitEndpoint("http://127.0.0.1:9000", 80))
        assertEquals("store.example.com" to 443, splitEndpoint("https://store.example.com", 443))
        assertEquals("store.example.com" to 9000, splitEndpoint("store.example.com", 9000))
        assertEquals("127.0.0.1" to 2375, splitEndpoint("", 2375))
    }

    @Test
    fun storeEndpointIsNullWhenBlank() {
        assertEquals(null, storeEndpointFrom(""))
        assertEquals(null, storeEndpointFrom(null))
        assertEquals("127.0.0.1" to 9000, storeEndpointFrom("http://127.0.0.1:9000"))
        assertEquals("s3.example.com" to 443, storeEndpointFrom("https://s3.example.com"))
    }

    @Test
    fun loopbackHostsAreRecognized() {
        assertTrue(isLoopback("localhost"))
        assertTrue(isLoopback("127.0.0.1"))
        assertFalse(isLoopback("s3.example.com"))
    }

    @Test
    fun wantsRemoteHonorsLocalAndDockerHost() {
        assertTrue(wantsRemote(emptySet(), "", "auto"))
        assertTrue(wantsRemote(emptySet(), "", null))
        assertFalse(wantsRemote(setOf("local"), "", "auto"))
        assertFalse(wantsRemote(emptySet(), "tcp://127.0.0.1:2375", "auto"))
        assertFalse(wantsRemote(emptySet(), "", "local"))
    }

    @Test
    fun wantsPublishExcludesDownStatusAndBuildOnly() {
        assertTrue(wantsPublish(emptySet()))
        assertTrue(wantsPublish(setOf("no-build")))
        assertFalse(wantsPublish(setOf("down")))
        assertFalse(wantsPublish(setOf("status")))
        assertFalse(wantsPublish(setOf("build-only")))
    }

    @Test
    fun ensureOpenHealsOnceWhenClosed() {
        var probes = 0
        var heals = 0
        val opened = ensureOpen(
            "tunnel",
            "127.0.0.1",
            2375,
            probe = { _, _ ->
                probes++
                probes > 1
            },
            heal = {
                heals++
                true
            },
        )
        assertTrue(opened)
        assertEquals(1, heals)
        assertEquals(2, probes)
    }

    @Test
    fun pgForwardEndpointDefaultsToLoopbackPublishedPort() {
        assertEquals("127.0.0.1" to 15432, pgForwardEndpoint(emptyMap()))
        assertEquals("127.0.0.1" to 15433, pgForwardEndpoint(mapOf("POSTGRES_HOST_PORT" to "15433")))
        assertEquals(
            "db.example" to 25432,
            pgForwardEndpoint(mapOf("POSTGRES_HOST" to "db.example", "POSTGRES_PORT" to "25432")),
        )
    }

    @Test
    fun ensureOpenStaysClosedWhenHealFails() {
        val opened = ensureOpen("tunnel", "127.0.0.1", 2375, probe = { _, _ -> false }, heal = { false })
        assertFalse(opened)
    }

    @Test
    fun assetAndSwPatternsExtractValues() {
        assertEquals("assets/index-AbC_1-2.js", assetName("<script src=\"assets/index-AbC_1-2.js\">"))
        assertEquals(null, assetName("no assets here"))
        assertEquals("v42", swVersion("const VERSION = 'v42';"))
        assertEquals(null, swVersion("const VERSION = 42;"))
    }

    @Test
    fun gatewayBaseUrlPrefersFirstTlsHost() {
        assertEquals("https://a.example", gatewayBaseUrl(mapOf("TLS_HOSTS" to "a.example, b.example"), false))
        assertEquals("http://localhost", gatewayBaseUrl(emptyMap(), false))
        assertEquals("http://localhost", gatewayBaseUrl(mapOf("TLS_HOSTS" to "a.example"), true))
    }

    @Test
    fun shouldVerifySkipsDownStatusBuildOnlyHelp() {
        assertTrue(shouldVerifyDeploy(emptySet()))
        assertTrue(shouldVerifyDeploy(setOf("times-up")))
        assertFalse(shouldVerifyDeploy(setOf("down")))
        assertFalse(shouldVerifyDeploy(setOf("status")))
        assertFalse(shouldVerifyDeploy(setOf("build-only")))
        assertFalse(shouldVerifyDeploy(setOf("help")))
    }

    private fun distDir(asset: String = "assets/index-AbC.js", sw: String? = "const VERSION = 'v1';"): java.io.File {
        val dir = java.io.File.createTempFile("dist-", "").apply {
            delete()
            mkdirs()
        }
        java.io.File(dir, "index.html").writeText("<script src=\"$asset\"></script>")
        if (sw != null) java.io.File(dir, "sw.js").writeText(sw)
        dir.deleteOnExit()
        return dir
    }

    @Test
    fun verifySkipsAppsWithoutBasePath() {
        val failures = verifyAppFailures("x", "", null, "http://localhost", "7", { _, _ -> null }, {})
        assertEquals(emptyList(), failures)
    }

    @Test
    fun verifyReportsMissingDist() {
        val failures = verifyAppFailures("x", "/x/", null, "http://localhost", "7", { _, _ -> null }, {})
        assertEquals(listOf("x: no local dist found to compare against"), failures)
    }

    @Test
    fun verifyReportsStaleAsset() {
        val fetch = { _: String, _: Boolean -> "<script src=\"assets/index-Old.js\"></script>" }
        val failures = verifyAppFailures("x", "/x/", distDir(), "http://localhost", "7", fetch, {})
        assertEquals(
            listOf("x: served asset assets/index-Old.js != local assets/index-AbC.js (stale deploy?)"),
            failures,
        )
    }

    @Test
    fun verifyReportsBadgeAndSwMismatch() {
        val fetch = { url: String, _: Boolean ->
            when {
                url.endsWith("/") -> "<script src=\"assets/index-AbC.js\"></script>"
                url.endsWith("index-AbC.js") -> "badge #6"
                else -> "const VERSION = 'v0';"
            }
        }
        val failures = verifyAppFailures("x", "/x/", distDir(), "http://localhost", "7", fetch, {})
        assertEquals(
            listOf(
                "x: bundle build badge is not #7 (stale deploy?)",
                "x: served sw version v0 != local v1",
            ),
            failures,
        )
    }

    @Test
    fun verifyPassesOnMatch() {
        val fetch = { url: String, _: Boolean ->
            when {
                url.endsWith("/") -> "<script src=\"assets/index-AbC.js\"></script>"
                url.endsWith("index-AbC.js") -> "badge #7"
                else -> "const VERSION = 'v1';"
            }
        }
        val failures = verifyAppFailures("x", "/x/", distDir(), "http://localhost", "7", fetch, {})
        assertEquals(emptyList(), failures)
    }

    @Test
    fun verifyRetriesUnreachableIndex() {
        var calls = 0
        val failures = verifyAppFailures(
            "x",
            "/x/",
            distDir(),
            "http://localhost",
            "7",
            fetch = { _, _ ->
                calls++
                null
            },
            sleep = {},
        )
        assertEquals(listOf("x: index unreachable at http://localhost/x/"), failures)
        assertEquals(5, calls)
    }
}
