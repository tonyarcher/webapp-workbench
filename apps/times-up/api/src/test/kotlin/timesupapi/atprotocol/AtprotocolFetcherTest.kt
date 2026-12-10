package timesupapi.atprotocol

import timesupapi.fetch.FakePinnedTransport
import timesupapi.fetch.fakeResponse
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

class AtprotocolFetcherTest {
    private fun fetcher(transport: FakePinnedTransport) =
        PinnedAtprotocolFetcher(allowLocal = true, transport = transport)

    @Test
    fun okReturnsBody() {
        val transport = FakePinnedTransport { _, _ -> fakeResponse(200, "{}".toByteArray()) }
        assertEquals(
            "{}",
            fetcher(transport).getJson("https://public.api.bsky.app/xrpc/app.bsky.actor.getProfile?actor=did:plc:x"),
        )
        assertEquals(1, transport.requests.size)
    }

    @Test
    fun notModifiedIsAnError() {
        val transport = FakePinnedTransport { _, _ -> fakeResponse(304) }
        val err = assertFailsWith<IllegalStateException> {
            fetcher(transport).getJson("https://public.api.bsky.app/xrpc/app.bsky.actor.getProfile?actor=did:plc:x")
        }
        assertEquals("HTTP 304", err.message)
    }

    @Test
    fun redirectFollowed() {
        val transport = FakePinnedTransport { url, _ ->
            if (url.endsWith(
                    "/old",
                )
            ) {
                fakeResponse(302, headers = mapOf("location" to "/new"))
            } else {
                fakeResponse(200, "{}".toByteArray())
            }
        }
        assertEquals("{}", fetcher(transport).getJson("https://public.api.bsky.app/old"))
        assertEquals(2, transport.requests.size)
        assertEquals("https://public.api.bsky.app/new", transport.requests[1].first)
    }

    @Test
    fun redirectLoopThrows() {
        val transport = FakePinnedTransport { _, _ -> fakeResponse(302, headers = mapOf("location" to "/loop")) }
        assertFailsWith<IllegalStateException> { fetcher(transport).getJson("https://public.api.bsky.app/loop") }
    }

    @Test
    fun httpErrorThrows() {
        val transport = FakePinnedTransport { _, _ -> fakeResponse(500, "nope".toByteArray()) }
        val err = assertFailsWith<IllegalStateException> { fetcher(transport).getJson("https://public.api.bsky.app/x") }
        assertEquals("HTTP 500", err.message)
    }

    @Test
    fun timeoutMessageNormalized() {
        val transport = FakePinnedTransport { _, _ -> throw java.io.IOException("Read timed out") }
        val err = assertFailsWith<IllegalStateException> { fetcher(transport).getJson("https://public.api.bsky.app/x") }
        assertEquals("Request timed out", err.message)
    }

    @Test
    fun illegalArgumentPropagatesUnwrapped() {
        val transport = FakePinnedTransport { _, _ -> fakeResponse(200, "{}".toByteArray()) }
        assertFailsWith<IllegalArgumentException> { fetcher(transport).getJson("ftp://example.social/x") }
    }

    @Test
    fun nullMessageIoFailureUsesFallbackText() {
        val transport = FakePinnedTransport { _, _ -> throw java.io.IOException(null as String?) }
        val err = assertFailsWith<IllegalStateException> { fetcher(transport).getJson("https://example.social/x") }
        assertEquals("fetch failed", err.message)
    }

    @Test
    fun ioFailurePassesMessage() {
        val transport = FakePinnedTransport { _, _ -> throw java.io.IOException("Connection refused") }
        val err = assertFailsWith<IllegalStateException> { fetcher(transport).getJson("https://public.api.bsky.app/x") }
        assertEquals("Connection refused", err.message)
    }
}
