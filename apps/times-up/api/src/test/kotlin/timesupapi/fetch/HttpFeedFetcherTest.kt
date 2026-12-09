package timesupapi.fetch

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue

class HttpFeedFetcherTest {
    private fun fetcher(transport: FakePinnedTransport, allowLocal: Boolean = true) =
        HttpFeedFetcher(allowLocal = allowLocal, transport = transport)

    @Test
    fun fetchOkWithHeaders() {
        val transport = FakePinnedTransport { _, _ -> fakeResponse(200, "<rss/>".toByteArray(), mapOf("etag" to "e1")) }
        val res = fetcher(transport).fetch("https://example.com/rss")
        assertEquals(200, res.status)
        assertEquals("<rss/>", res.text)
        assertEquals("e1", res.etag)
    }

    @Test
    fun notModified() {
        val transport = FakePinnedTransport { _, _ -> fakeResponse(304) }
        val res = fetcher(transport).fetch("https://example.com/rss", etag = "e1")
        assertEquals(304, res.status)
    }

    @Test
    fun httpErrorThrows() {
        val transport = FakePinnedTransport { _, _ -> fakeResponse(500, "nope".toByteArray()) }
        assertFailsWith<IllegalStateException> { fetcher(transport).fetch("https://example.com/rss") }
    }

    @Test
    fun redirectFollows() {
        val transport = FakePinnedTransport { url, _ ->
            if (url.endsWith(
                    "/go",
                )
            ) {
                fakeResponse(
                    302,
                    headers = mapOf("location" to "/feed"),
                )
            } else {
                fakeResponse(200, "<rss/>".toByteArray())
            }
        }
        val res = fetcher(transport).fetch("https://example.com/go")
        assertEquals(200, res.status)
        assertEquals(2, transport.requests.size)
    }

    @Test
    fun redirectLoopThrows() {
        val transport = FakePinnedTransport { _, _ -> fakeResponse(302, headers = mapOf("location" to "/loop")) }
        assertFailsWith<IllegalStateException> { fetcher(transport).fetch("https://example.com/loop") }
    }

    @Test
    fun localBlockedWithoutFlag() {
        val transport = FakePinnedTransport { _, _ -> fakeResponse(200, "<rss/>".toByteArray()) }
        assertFailsWith<IllegalArgumentException> {
            fetcher(transport, allowLocal = false).fetch("http://127.0.0.1/rss")
        }
    }

    @Test
    fun deadPortThrows() {
        val transport = FakePinnedTransport { _, _ -> throw java.io.IOException("Connection refused") }
        assertFailsWith<IllegalStateException> { fetcher(transport).fetch("https://example.com/rss") }
    }

    @Test
    fun unresolvableHostThrows() {
        val transport = FakePinnedTransport { _, _ -> throw java.net.UnknownHostException("nonexistent.invalid") }
        assertFailsWith<IllegalStateException> { fetcher(transport).fetch("https://example.com/rss") }
    }

    @Test
    fun conditionalHeadersSent() {
        val transport = FakePinnedTransport { _, _ -> fakeResponse(304) }
        val res = fetcher(transport).fetch("https://example.com/rss", etag = "e1", lastModified = "m1")
        assertEquals(304, res.status)
        val sent = transport.requests.single().second
        assertEquals("e1", sent["If-None-Match"])
        assertEquals("m1", sent["If-Modified-Since"])
    }

    @Test
    fun oversizedStreamingBodyIsRejected() {
        val transport = FakePinnedTransport { _, _ -> throw BodyTooLargeException() }
        val err = assertFailsWith<IllegalStateException> {
            fetcher(transport).fetch("https://example.com/rss")
        }
        assertEquals("feed too large", err.message)
    }

    @Test
    fun redirectWithoutLocationThrows() {
        val transport = FakePinnedTransport { _, _ -> fakeResponse(302) }
        assertFailsWith<IllegalStateException> { fetcher(transport).fetch("https://example.com/rss") }
    }

    @Test
    fun illegalArgumentFromTransportPropagatesUnwrapped() {
        val transport = FakePinnedTransport { _, _ -> throw IllegalArgumentException("bad url") }
        assertFailsWith<IllegalArgumentException> { fetcher(transport).fetch("https://example.com/rss") }
    }

    @Test
    fun timeoutMessageIsNormalized() {
        val transport = FakePinnedTransport { _, _ -> throw java.io.IOException("Read timed out") }
        val err = assertFailsWith<IllegalStateException> { fetcher(transport).fetch("https://example.com/rss") }
        assertEquals("Request timed out", err.message)
    }

    @Test
    fun nullMessageIoFailureUsesFallbackText() {
        val transport = FakePinnedTransport { _, _ -> throw java.io.IOException(null as String?) }
        val err = assertFailsWith<IllegalStateException> { fetcher(transport).fetch("https://example.com/rss") }
        assertEquals("fetch failed", err.message)
    }

    @Test
    fun userAgentSent() {
        val transport = FakePinnedTransport { _, _ -> fakeResponse(200, "<rss/>".toByteArray()) }
        fetcher(transport).fetch("https://example.com/rss")
        assertTrue(transport.requests.single().second["User-Agent"].orEmpty().isNotBlank())
    }

    @Test
    fun permanentRedirectMarksMoved() {
        for (code in listOf(301, 308)) {
            val transport = FakePinnedTransport { url, _ ->
                if (url.endsWith(
                        "/go",
                    )
                ) {
                    fakeResponse(
                        code,
                        headers = mapOf("location" to "/feed"),
                    )
                } else {
                    fakeResponse(200, "<rss/>".toByteArray())
                }
            }
            val res = fetcher(transport).fetch("https://example.com/go")
            assertEquals(200, res.status)
            assertEquals(true, res.movedPermanently)
        }
    }

    @Test
    fun lastModifiedPassesThrough() {
        val transport = FakePinnedTransport { _, _ ->
            fakeResponse(200, "<rss/>".toByteArray(), mapOf("last-modified" to "m1"))
        }
        assertEquals("m1", fetcher(transport).fetch("https://example.com/rss").lastModified)
    }
}
