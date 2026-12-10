package timesupapi.activitypub

import timesupapi.fetch.FakePinnedTransport
import timesupapi.fetch.RobotsFetcher
import timesupapi.fetch.RobotsGate
import timesupapi.fetch.RobotsPolicy
import timesupapi.fetch.RobotsResponse
import timesupapi.fetch.fakeResponse
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue

class ActivityPubFetcherTest {
    private fun fetcher(transport: FakePinnedTransport, robots: RobotsGate? = null) =
        PinnedActivityPubFetcher(allowLocal = true, robots = robots, transport = transport)

    @Test
    fun okPassesBodyAndValidators() {
        val transport = FakePinnedTransport { _, _ ->
            fakeResponse(200, "{}".toByteArray(), mapOf("etag" to "e1", "last-modified" to "m1"))
        }
        val res = fetcher(transport).getJson("https://example.social/users/alice", "e0", "m0")
        assertEquals(200, res.status)
        assertEquals("{}", res.bodyText)
        assertEquals("e1", res.etag)
        assertEquals("m1", res.lastModified)
        val sent = transport.requests.single().second
        assertTrue(sent["Accept"].orEmpty().contains("application/activity+json"), sent.toString())
        assertEquals("e0", sent["If-None-Match"])
        assertEquals("m0", sent["If-Modified-Since"])
    }

    @Test
    fun notModifiedHasNoBody() {
        val transport = FakePinnedTransport { _, _ -> fakeResponse(304) }
        val res = fetcher(transport).getJson("https://example.social/users/alice")
        assertEquals(304, res.status)
        assertEquals(null, res.bodyText)
    }

    @Test
    fun redirectIsFollowedOnce() {
        val transport = FakePinnedTransport { url, _ ->
            if (url.endsWith("/old")) {
                fakeResponse(302, headers = mapOf("location" to "/users/alice"))
            } else {
                fakeResponse(200, "{}".toByteArray())
            }
        }
        val res = fetcher(transport).getJson("https://example.social/old")
        assertEquals(200, res.status)
        assertEquals("https://example.social/users/alice", res.finalUrl)
        assertEquals(2, transport.requests.size)
    }

    @Test
    fun redirectLoopThrows() {
        val transport = FakePinnedTransport { _, _ -> fakeResponse(302, headers = mapOf("location" to "/loop")) }
        assertFailsWith<IllegalStateException> { fetcher(transport).getJson("https://example.social/loop") }
    }

    @Test
    fun httpErrorThrows() {
        val transport = FakePinnedTransport { _, _ -> fakeResponse(500, "nope".toByteArray()) }
        val err = assertFailsWith<IllegalStateException> { fetcher(transport).getJson("https://example.social/x") }
        assertEquals("HTTP 500", err.message)
    }

    @Test
    fun ioFailureIsWrapped() {
        val transport = FakePinnedTransport { _, _ -> throw java.io.IOException("Connection refused") }
        val err = assertFailsWith<IllegalStateException> { fetcher(transport).getJson("https://example.social/x") }
        assertEquals("Connection refused", err.message)
    }

    @Test
    fun robotsBlockStopsFetchBeforeTransport() {
        val gate = RobotsGate(
            object : RobotsFetcher {
                override fun fetch(origin: String) = RobotsResponse(200, "User-agent: *\nDisallow: /")
            },
        )
        val transport = FakePinnedTransport { _, _ -> fakeResponse(200, "{}".toByteArray()) }
        val err = assertFailsWith<IllegalStateException> {
            fetcher(transport, gate).getJson("https://example.social/users/alice")
        }
        assertEquals("blocked by robots.txt", err.message)
        assertTrue(transport.requests.isEmpty())
    }

    @Test
    fun badSchemeIsIllegalArgumentNotWrapped() {
        val transport = FakePinnedTransport { _, _ -> fakeResponse(200, "{}".toByteArray()) }
        assertFailsWith<IllegalArgumentException> { fetcher(transport).getJson("ftp://example.social/x") }
    }

    @Test
    fun timeoutMessageIsNormalized() {
        val transport = FakePinnedTransport { _, _ -> throw java.io.IOException("Read timed out") }
        val err = assertFailsWith<IllegalStateException> { fetcher(transport).getJson("https://example.social/x") }
        assertEquals("Request timed out", err.message)
    }

    @Test
    fun badRedirectLocationThrows() {
        val transport = FakePinnedTransport { _, _ -> fakeResponse(302, headers = mapOf("location" to "ht tp://bad")) }
        val err = assertFailsWith<IllegalStateException> { fetcher(transport).getJson("https://example.social/x") }
        assertEquals("Bad redirect", err.message)
    }
}
