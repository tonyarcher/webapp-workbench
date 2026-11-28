package timesupapi.interests

import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import org.mockito.kotlin.any
import org.mockito.kotlin.mock
import org.mockito.kotlin.never
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import timesupapi.fetch.FeedFetcher
import timesupapi.fetch.FetchResult
import java.time.Clock
import java.time.Duration
import java.time.Instant
import java.time.ZoneOffset
import kotlin.test.assertEquals
import kotlin.test.assertNull

class ResolutionServiceTest {
    private val now = Instant.parse("2026-11-28T12:00:00Z")
    private val cache: ResolutionCacheRepo = mock()

    private fun service(feeds: FeedFetcher): ResolutionService = ResolutionService(cache, feeds).also {
        it.clock = Clock.fixed(now, ZoneOffset.UTC)
    }

    @Test
    fun `resolves publisher host through safe feed fetcher`() {
        whenever(cache.findByLabelKey("reuters")).thenReturn(null)
        whenever(cache.save(any<ResolutionCacheEntity>())).thenAnswer { it.getArgument(0) }
        val xml = "<rss><channel><item><source url=\"https://www.reuters.com\">Reuters</source></item></channel></rss>"

        val result = service(FakeFeedFetcher { FetchResult(200, xml) }).resolve("Reuters")

        assertEquals("reuters.com", result.host)
        assertEquals(0.7, result.confidence)
        assertNull(result.retryAt)
        verify(cache).save(any<ResolutionCacheEntity>())
    }

    @Test
    fun `rate limit response is cached with backoff`() {
        whenever(cache.findByLabelKey("reuters")).thenReturn(null)
        whenever(cache.save(any<ResolutionCacheEntity>())).thenAnswer { it.getArgument(0) }

        val result = service(FakeFeedFetcher { throw IllegalStateException("HTTP 429") }).resolve("Reuters")

        assertNull(result.host)
        assertEquals(now.plus(Duration.ofMinutes(5)), result.retryAt)
    }

    @Test
    fun `malformed response waits before retry`() {
        whenever(cache.findByLabelKey("reuters")).thenReturn(null)
        whenever(cache.save(any<ResolutionCacheEntity>())).thenAnswer { it.getArgument(0) }

        val result = service(FakeFeedFetcher { FetchResult(200, "not xml") }).resolve("Reuters")

        assertNull(result.host)
        assertEquals(now.plus(Duration.ofHours(6)), result.retryAt)
    }

    @Test
    fun `ambiguous publisher hosts abstain`() {
        whenever(cache.findByLabelKey("apple")).thenReturn(null)
        whenever(cache.save(any<ResolutionCacheEntity>())).thenAnswer { it.getArgument(0) }
        val xml = "<rss><channel><item><source url=\"https://apple.com\">Apple</source></item>" +
            "<item><source url=\"https://other.example\">Other</source></item></channel></rss>"

        val result = service(FakeFeedFetcher { FetchResult(200, xml) }).resolve("Apple")

        assertNull(result.host)
        assertEquals(now.plus(Duration.ofHours(6)), result.retryAt)
    }

    @Test
    fun `ssrf refusal is not cached as an empty result`() {
        whenever(cache.findByLabelKey("reuters")).thenReturn(null)
        val service = service(FakeFeedFetcher { throw IllegalArgumentException("private address") })

        assertThrows<IllegalArgumentException> { service.resolve("Reuters") }
        verify(cache, never()).save(any<ResolutionCacheEntity>())
    }

    @Test
    fun `cache hit avoids network`() {
        whenever(cache.findByLabelKey("reuters")).thenReturn(
            ResolutionCacheEntity(labelKey = "reuters", host = "reuters.com", confidence = 0.7),
        )
        var calls = 0
        val result = service(
            FakeFeedFetcher {
                calls++
                FetchResult(200, "")
            },
        ).resolve("Reuters")

        assertEquals("reuters.com", result.host)
        assertEquals(0, calls)
    }

    private class FakeFeedFetcher(private val block: () -> FetchResult) : FeedFetcher {
        override fun fetch(url: String, etag: String?, lastModified: String?): FetchResult = block()
    }
}
