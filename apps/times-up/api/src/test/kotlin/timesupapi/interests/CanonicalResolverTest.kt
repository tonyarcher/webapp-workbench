package timesupapi.interests

import timesupapi.fetch.FakePinnedTransport
import timesupapi.fetch.PinnedResponse
import java.io.IOException
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class CanonicalResolverTest {
    private fun resolver(handler: (String) -> PinnedResponse): CanonicalResolver =
        CanonicalResolver(transport = FakePinnedTransport { url, _ -> handler(url) })

    private fun ok() = PinnedResponse(200, emptyMap(), ByteArray(0))

    private fun redirect(location: String) = PinnedResponse(301, mapOf("Location" to listOf(location)), ByteArray(0))

    @Test
    fun normalizesWwwTrailingSlashAndQueryOnSuccess() {
        val resolved = resolver { ok() }.resolve("https://www.Example.COM/feed/?x=1")
        assertEquals("https://example.com/feed", resolved)
    }

    @Test
    fun followsRedirectChainWithRelativeLocation() {
        val resolved = resolver { url ->
            when (url) {
                "http://example.com/feed" -> redirect("/rss")
                "http://example.com/rss" -> ok()
                else -> PinnedResponse(404, emptyMap(), ByteArray(0))
            }
        }.resolve("http://example.com/feed")
        assertEquals("https://example.com/rss", resolved)
    }

    @Test
    fun givesUpAfterTooManyRedirects() {
        val resolved = resolver { redirect("http://example.com/loop") }.resolve("http://example.com/loop")
        assertNull(resolved)
    }

    @Test
    fun returnsNullOnErrorStatusWithoutLocation() {
        val resolved = resolver { PinnedResponse(500, emptyMap(), ByteArray(0)) }.resolve("https://example.com/feed")
        assertNull(resolved)
    }

    @Test
    fun returnsNullWhenTransportThrows() {
        val resolved = resolver { throw IOException("boom") }.resolve("https://example.com/feed")
        assertNull(resolved)
    }

    @Test
    fun redirectWithoutLocationReturnsNull() {
        val noLocation = PinnedResponse(301, emptyMap(), ByteArray(0))
        assertNull(resolver { noLocation }.resolve("http://example.com/feed"))
    }

    @Test
    fun malformedLocationReturnsNull() {
        val resolved = resolver { redirect("ht tp://bad url") }.resolve("http://example.com/feed")
        assertNull(resolved)
    }

    @Test
    fun normalizeHandlesHostlessOpaqueAndInvalidUrls() {
        val unit = CanonicalResolver(transport = FakePinnedTransport { _, _ -> ok() })
        assertNull(unit.normalize("mailto:someone@example.com"))
        assertNull(unit.normalize("ht tp://bad url"))
        assertEquals("https://example.com", unit.normalize("https://example.com"))
        assertEquals("https://example.com", unit.normalize("https://example.com/"))
    }
}
