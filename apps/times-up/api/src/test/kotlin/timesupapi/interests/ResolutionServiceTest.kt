package timesupapi.interests

import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import org.mockito.kotlin.any
import org.mockito.kotlin.argumentCaptor
import org.mockito.kotlin.mock
import org.mockito.kotlin.never
import org.mockito.kotlin.verify
import org.mockito.kotlin.verifyNoInteractions
import org.mockito.kotlin.whenever
import timesupapi.fetch.FakePinnedTransport
import timesupapi.fetch.FeedFetcher
import timesupapi.fetch.FetchResult
import timesupapi.fetch.PageFetcher
import timesupapi.fetch.PinnedResponse
import timesupapi.scrape.DiscoveryResult
import timesupapi.scrape.FeedDiscoveryService
import java.time.Clock
import java.time.Duration
import java.time.Instant
import java.time.ZoneOffset
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

class ResolutionServiceTest {
    private val now = Instant.parse("2026-11-28T12:00:00Z")
    private val cache: ResolutionCacheRepo = mock()
    private val sourceXml =
        "<rss><channel><item><source url=\"https://www.reuters.com\">Reuters</source></item></channel></rss>"
    private val feedXml = "<rss><channel><title>Reuters</title></channel></rss>"
    private val siteHtml =
        """<html><head><link rel="alternate" type="application/rss+xml" href="/feed" title="Reuters"></head></html>"""

    private fun service(feeds: FeedFetcher, pages: PageFetcher = FakePageFetcher { siteHtml }): ResolutionService =
        ResolutionService(cache, feeds, pages).also {
            it.clock = Clock.fixed(now, ZoneOffset.UTC)
            it.minDelayMs = 0L
            it.limiter = ResolutionRateLimiter({ now }, 0L, 1_000L, 10)
            it.sleeper = {}
            it.canonical = CanonicalResolver(
                transport = FakePinnedTransport { _, _ -> PinnedResponse(200, emptyMap(), ByteArray(0)) },
            )
        }

    @Test
    fun `resolves publisher and feed urls through safe fetch seams`() {
        whenever(cache.findByLabelKey("reuters")).thenReturn(null)
        whenever(cache.save(any<ResolutionCacheEntity>())).thenAnswer { it.getArgument(0) }
        val feeds = FakeFeedFetcher { url ->
            if (url.startsWith("https://news.google.com/")) FetchResult(200, sourceXml) else FetchResult(200, feedXml)
        }

        val result = service(feeds).resolve("Reuters")

        assertEquals("reuters.com", result.host)
        assertEquals(0.7, result.confidence)
        assertEquals(listOf("https://reuters.com/feed"), result.feedUrls)
        assertNull(result.retryAt)
        val saved = argumentCaptor<ResolutionCacheEntity>()
        verify(cache).save(saved.capture())
        assertEquals("https://reuters.com/feed", saved.firstValue.feedUrls)
    }

    @Test
    fun `minimum delay gates google news page and feed requests`() {
        val clock = MutableClock(now)
        val sleeps = mutableListOf<Long>()
        whenever(cache.findByLabelKey("reuters")).thenReturn(null)
        whenever(cache.save(any<ResolutionCacheEntity>())).thenAnswer { it.getArgument(0) }

        delayedService(clock, sleeps).resolve("Reuters")

        assertEquals(listOf(200L, 200L), sleeps)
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
    fun `server failure backs off without a hot retry`() {
        whenever(cache.findByLabelKey("reuters")).thenReturn(null)
        whenever(cache.save(any<ResolutionCacheEntity>())).thenAnswer { it.getArgument(0) }

        val result = service(FakeFeedFetcher { throw IllegalStateException("HTTP 503") }).resolve("Reuters")

        assertEquals(now.plus(Duration.ofMinutes(1)), result.retryAt)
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
        val xml = """<rss><channel><item><source url="https://apple.com">Apple</source></item>""" +
            """<item><source url="https://other.example">Other</source></item></channel></rss>"""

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
    fun `cache hit avoids network and returns permanent feed urls`() {
        whenever(cache.findByLabelKey("reuters")).thenReturn(
            ResolutionCacheEntity(
                labelKey = "reuters",
                host = "reuters.com",
                confidence = 0.7,
                feedUrls = "https://reuters.com/feed",
            ),
        )
        var calls = 0
        val result = service(
            FakeFeedFetcher {
                calls++
                FetchResult(200, "")
            },
            FakePageFetcher {
                calls++
                siteHtml
            },
        ).resolve("Reuters")

        assertEquals("reuters.com", result.host)
        assertEquals(listOf("https://reuters.com/feed"), result.feedUrls)
        assertEquals(0, calls)
    }

    @Test
    fun `discovery failure keeps the host and schedules a retry`() {
        whenever(cache.findByLabelKey("reuters")).thenReturn(null)
        whenever(cache.save(any<ResolutionCacheEntity>())).thenAnswer { it.getArgument(0) }
        val feeds = FakeFeedFetcher { url ->
            if (url.startsWith("https://news.google.com/")) {
                FetchResult(200, sourceXml)
            } else {
                throw IllegalStateException("HTTP 503")
            }
        }

        val result = service(feeds, FakePageFetcher { throw IllegalStateException("timeout") }).resolve("Reuters")

        assertEquals("reuters.com", result.host)
        assertTrue(result.feedUrls.isEmpty())
        assertEquals(now.plus(Duration.ofMinutes(1)), result.retryAt)
    }

    @Test
    fun `empty labels do not touch cache or network`() {
        var calls = 0
        val result = service(
            FakeFeedFetcher {
                calls++
                FetchResult(200, sourceXml)
            },
        ).resolve(" ")

        assertNull(result.host)
        assertEquals(0, calls)
        verifyNoInteractions(cache)
    }

    @Test
    fun `cached failure skips the network until retry is due`() {
        val retryAt = now.plus(Duration.ofMinutes(5))
        whenever(cache.findByLabelKey("reuters")).thenReturn(
            ResolutionCacheEntity(labelKey = "reuters", nextAttemptAt = retryAt),
        )

        val result = service(FakeFeedFetcher { FetchResult(200, sourceXml) }).resolve("Reuters")

        assertEquals(retryAt, result.retryAt)
    }

    @Test
    fun `cached host discovers and persists feed urls when due`() {
        val cached = ResolutionCacheEntity(labelKey = "reuters", host = "reuters.com", confidence = 0.7)
        whenever(cache.findByLabelKey("reuters")).thenReturn(cached)
        whenever(cache.save(any<ResolutionCacheEntity>())).thenAnswer { it.getArgument(0) }

        val result = service(routedFeeds()).resolve("Reuters")

        assertEquals(listOf("https://reuters.com/feed"), result.feedUrls)
        assertEquals("https://reuters.com/feed", cached.feedUrls)
        assertNull(cached.nextAttemptAt)
    }

    @Test
    fun `cached host discovery failure keeps a due retry`() {
        val cached = ResolutionCacheEntity(labelKey = "reuters", host = "reuters.com", confidence = 0.7)
        whenever(cache.findByLabelKey("reuters")).thenReturn(cached)
        whenever(cache.save(any<ResolutionCacheEntity>())).thenAnswer { it.getArgument(0) }
        val feeds = FakeFeedFetcher { throw IllegalStateException("HTTP 503") }

        val result = service(feeds, FakePageFetcher { throw IllegalStateException("timeout") }).resolve("Reuters")

        assertEquals("reuters.com", result.host)
        assertEquals(now.plus(Duration.ofMinutes(1)), result.retryAt)
    }

    @Test
    fun `timeout without an http status uses server backoff`() {
        whenever(cache.findByLabelKey("reuters")).thenReturn(null)
        whenever(cache.save(any<ResolutionCacheEntity>())).thenAnswer { it.getArgument(0) }

        val result = service(FakeFeedFetcher { throw IllegalStateException("Request timed out") }).resolve("Reuters")

        assertEquals(now.plus(Duration.ofMinutes(1)), result.retryAt)
    }

    @Test
    fun `unsafe publisher source urls are ignored`() {
        whenever(cache.findByLabelKey("reuters")).thenReturn(null)
        whenever(cache.save(any<ResolutionCacheEntity>())).thenAnswer { it.getArgument(0) }
        val xml = "<rss><channel><item><source url=\"javascript:alert(1)\">Reuters</source></item></channel></rss>"

        val result = service(FakeFeedFetcher { FetchResult(200, xml) }).resolve("Reuters")

        assertNull(result.host)
        assertEquals(now.plus(Duration.ofHours(6)), result.retryAt)
    }

    @Test
    fun `discovery ssrf refusal propagates without caching a host`() {
        whenever(cache.findByLabelKey("reuters")).thenReturn(null)
        val service = service(routedFeeds(), FakePageFetcher { throw IllegalArgumentException("private address") })

        assertThrows<IllegalArgumentException> { service.resolve("Reuters") }
        verify(cache, never()).save(any<ResolutionCacheEntity>())
    }

    @Test
    fun `interrupted request loop stops before fetching`() {
        whenever(cache.findByLabelKey("reuters")).thenReturn(null)
        whenever(cache.save(any<ResolutionCacheEntity>())).thenAnswer { it.getArgument(0) }
        var calls = 0
        val service = service(
            FakeFeedFetcher {
                calls++
                FetchResult(200, sourceXml)
            },
        )
        Thread.currentThread().interrupt()
        try {
            val result = service.resolve("Reuters")
            assertEquals(now.plus(Duration.ofMinutes(1)), result.retryAt)
            assertEquals(0, calls)
        } finally {
            Thread.interrupted()
        }
    }

    @Test
    fun `cached host respects a future discovery retry`() {
        val retryAt = now.plus(Duration.ofMinutes(1))
        whenever(cache.findByLabelKey("reuters")).thenReturn(
            ResolutionCacheEntity(labelKey = "reuters", host = "reuters.com", nextAttemptAt = retryAt),
        )
        var calls = 0
        val result = service(
            FakeFeedFetcher {
                calls++
                FetchResult(200, sourceXml)
            },
            FakePageFetcher {
                calls++
                siteHtml
            },
        ).resolve("Reuters")

        assertEquals("reuters.com", result.host)
        assertEquals(retryAt, result.retryAt)
        assertEquals(0, calls)
    }

    @Test
    fun `empty discovery result waits before another attempt`() {
        val discovery: FeedDiscoveryService = mock()
        whenever(
            discovery.discover("https://reuters.com"),
        ).thenReturn(DiscoveryResult("https://reuters.com", null, emptyList()))
        whenever(cache.findByLabelKey("reuters")).thenReturn(null)
        whenever(cache.save(any<ResolutionCacheEntity>())).thenAnswer { it.getArgument(0) }
        val service = service(routedFeeds())
        service.discovery = discovery

        val result = service.resolve("Reuters")

        assertEquals("reuters.com", result.host)
        assertEquals(now.plus(Duration.ofHours(6)), result.retryAt)
    }

    @Test
    fun `non retryable http failure uses the default backoff`() {
        whenever(cache.findByLabelKey("reuters")).thenReturn(null)
        whenever(cache.save(any<ResolutionCacheEntity>())).thenAnswer { it.getArgument(0) }

        val result = service(FakeFeedFetcher { throw IllegalStateException("HTTP 404") }).resolve("Reuters")

        assertEquals(now.plus(Duration.ofMinutes(1)), result.retryAt)
    }

    @Test
    fun `missing response body waits before retry`() {
        whenever(cache.findByLabelKey("reuters")).thenReturn(null)
        whenever(cache.save(any<ResolutionCacheEntity>())).thenAnswer { it.getArgument(0) }

        val result = service(FakeFeedFetcher { FetchResult(200, null) }).resolve("Reuters")

        assertNull(result.host)
        assertEquals(now.plus(Duration.ofHours(6)), result.retryAt)
    }

    @Test
    fun `blank source attributes are ignored`() {
        whenever(cache.findByLabelKey("reuters")).thenReturn(null)
        whenever(cache.save(any<ResolutionCacheEntity>())).thenAnswer { it.getArgument(0) }
        val xml = "<rss><channel><item><source url=\"\">Reuters</source></item></channel></rss>"

        val result = service(FakeFeedFetcher { FetchResult(200, xml) }).resolve("Reuters")

        assertNull(result.host)
    }

    @Test
    fun `valid feed without source attributes abstains`() {
        whenever(cache.findByLabelKey("reuters")).thenReturn(null)
        whenever(cache.save(any<ResolutionCacheEntity>())).thenAnswer { it.getArgument(0) }

        val result = service(FakeFeedFetcher { FetchResult(200, "<rss><channel></channel></rss>") }).resolve("Reuters")

        assertNull(result.host)
        assertEquals(now.plus(Duration.ofHours(6)), result.retryAt)
    }

    @Test
    fun `feed url cache encoding is stable and deduplicated`() {
        val encoded = ResolutionFeedUrls.encode(listOf("https://one.example/feed", "https://one.example/feed"))
        assertEquals("https://one.example/feed", encoded)
        assertEquals(listOf("https://one.example/feed"), ResolutionFeedUrls.decode(encoded))
        assertTrue(ResolutionFeedUrls.decode(" \n").isEmpty())
        assertTrue(ResolutionFeedUrls.decode(null).isEmpty())
    }

    private fun routedFeeds(): FeedFetcher = FakeFeedFetcher { url ->
        if (url.startsWith("https://news.google.com/")) FetchResult(200, sourceXml) else FetchResult(200, feedXml)
    }

    private fun delayedService(clock: MutableClock, sleeps: MutableList<Long>): ResolutionService =
        service(routedFeeds()).also {
            it.clock = clock
            it.minDelayMs = 200L
            it.limiter = ResolutionRateLimiter({ clock.instant() }, 200L, 1_000L, 10)
            it.sleeper = { delay ->
                sleeps.add(delay)
                clock.now = clock.now.plusMillis(delay)
            }
        }

    private class MutableClock(var now: Instant) : Clock() {
        override fun getZone(): ZoneOffset = ZoneOffset.UTC
        override fun withZone(zone: java.time.ZoneId): Clock = this
        override fun instant(): Instant = now
    }

    private class FakeFeedFetcher(private val block: (String) -> FetchResult) : FeedFetcher {
        override fun fetch(url: String, etag: String?, lastModified: String?): FetchResult = block(url)
    }

    private class FakePageFetcher(private val block: () -> String) : PageFetcher {
        override fun fetchHtml(url: String): String = block()
    }
}
