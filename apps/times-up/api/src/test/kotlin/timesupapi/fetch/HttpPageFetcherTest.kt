package timesupapi.fetch

import java.nio.charset.StandardCharsets
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue

class HttpPageFetcherTest {
    private fun fetcher(handler: (String, Map<String, String>) -> PinnedResponse) =
        HttpPageFetcher(allowLocal = true, transport = FakePinnedTransport(handler))

    @Test
    fun fetchesHtmlBody() {
        val fetcher =
            fetcher { _, _ ->
                fakeResponse(
                    200,
                    "<html><body>hello</body></html>".toByteArray(),
                    mapOf("content-type" to "text/html; charset=utf-8"),
                )
            }
        assertTrue(fetcher.fetchHtml("https://example.com/ok").contains("hello"))
    }

    @Test
    fun followsRedirects() {
        val fetcher = fetcher { url, _ ->
            if (url.endsWith(
                    "/a",
                )
            ) {
                fakeResponse(302, headers = mapOf("location" to "/b"))
            } else {
                fakeResponse(200, "done".toByteArray())
            }
        }
        assertEquals("done", fetcher.fetchHtml("https://example.com/a"))
    }

    @Test
    fun malformedRedirectBecomesFetchFailure() {
        val fetcher = fetcher { _, _ -> fakeResponse(302, headers = mapOf("location" to "ftp://example.com/feed")) }
        assertFailsWith<IllegalStateException> { fetcher.fetchHtml("https://example.com/redirect") }
    }

    @Test
    fun failsOnHttpError() {
        val fetcher = fetcher { _, _ -> fakeResponse(404) }
        assertFailsWith<IllegalStateException> { fetcher.fetchHtml("https://example.com/bad") }
    }

    @Test
    fun failsOnTooManyRedirects() {
        val fetcher = fetcher { _, _ -> fakeResponse(302, headers = mapOf("location" to "/loop")) }
        assertFailsWith<IllegalStateException> { fetcher.fetchHtml("https://example.com/loop") }
    }

    @Test
    fun honorsCharset() {
        val fetcher = fetcher { _, _ ->
            fakeResponse(
                200,
                "café".toByteArray(StandardCharsets.ISO_8859_1),
                mapOf("content-type" to "text/html; charset=iso-8859-1"),
            )
        }
        assertTrue(fetcher.fetchHtml("https://example.com/latin").contains("café"))
    }

    @Test
    fun defaultsCharsetOnUnknown() {
        val fetcher = fetcher { _, _ ->
            fakeResponse(200, "hi".toByteArray(), mapOf("content-type" to "text/html; charset=bogus-charset"))
        }
        assertEquals("hi", fetcher.fetchHtml("https://example.com/plain"))
    }
}
