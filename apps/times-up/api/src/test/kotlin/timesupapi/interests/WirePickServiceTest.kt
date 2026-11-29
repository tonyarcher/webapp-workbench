package timesupapi.interests

import org.junit.jupiter.api.Test
import org.junit.jupiter.api.extension.ExtendWith
import org.mockito.Mock
import org.mockito.junit.jupiter.MockitoExtension
import org.mockito.kotlin.whenever
import timesupapi.fetch.FeedFetcher
import timesupapi.fetch.FetchResult
import java.time.Clock
import java.time.Instant
import java.time.ZoneOffset
import java.util.UUID
import kotlin.test.assertEquals
import kotlin.test.assertTrue

@ExtendWith(MockitoExtension::class)
class WirePickServiceTest {
    @Mock
    lateinit var interests: InterestRepo

    @Mock
    lateinit var flags: InterestFlagsService

    private val userId = UUID.randomUUID()
    private val now = Instant.parse("2026-11-28T12:00:00Z")

    @Test
    fun `wire picks use top interests and cache results`() {
        whenever(flags.flags()).thenReturn(InterestFlags(true, true, true, true))
        whenever(interests.findByUserIdAndEnabled(userId, true)).thenReturn(
            listOf(
                InterestEntity(userId = userId, label = "Energy", key = "energy", weight = 3.0),
                InterestEntity(userId = userId, label = "Reuters", key = "reuters", weight = 2.0, kind = "SOURCE"),
            ),
        )
        var calls = 0
        val fetcher = object : FeedFetcher {
            override fun fetch(url: String, etag: String?, lastModified: String?): FetchResult {
                calls++
                return FetchResult(200, xml)
            }
        }
        val service = WirePickService(interests, fetcher, flags)
        service.clock = Clock.fixed(now, ZoneOffset.UTC)

        val first = service.picks(userId)
        val second = service.picks(userId)

        assertEquals(3, first.size)
        assertEquals("Story one", first[0].title)
        assertEquals("Publisher", first[0].source)
        assertEquals("Energy", first[0].interest)
        assertEquals(first, second)
        assertEquals(1, calls)
        service.clock = Clock.fixed(now.plusSeconds(1_801), ZoneOffset.UTC)
        service.picks(userId)
        assertEquals(2, calls)
    }

    @Test
    fun `missing body and fetch failures return no picks`() {
        whenever(flags.flags()).thenReturn(InterestFlags(true, true, true, true))
        whenever(interests.findByUserIdAndEnabled(userId, true)).thenReturn(
            listOf(InterestEntity(userId = userId, label = "Energy", key = "energy")),
        )
        val noBody = WirePickService(interests, fetcher { FetchResult(200) }, flags)
        assertTrue(noBody.picks(userId).isEmpty())
        val failed = WirePickService(interests, fetcher { throw IllegalStateException("down") }, flags)
        assertTrue(failed.picks(userId).isEmpty())
    }

    @Test
    fun `no interests and non-positive limits return no picks`() {
        whenever(flags.flags()).thenReturn(InterestFlags(true, true, true, true))
        whenever(interests.findByUserIdAndEnabled(userId, true)).thenReturn(emptyList())
        val service = WirePickService(interests, fetcher { FetchResult(200, xml) }, flags)
        assertTrue(service.picks(userId).isEmpty())
        val otherUser = UUID.randomUUID()
        whenever(interests.findByUserIdAndEnabled(otherUser, true)).thenReturn(
            listOf(InterestEntity(userId = otherUser, label = "Energy", key = "energy")),
        )
        assertTrue(service.picks(otherUser, -1).isEmpty())
    }

    @Test
    fun `sensor flag off avoids network`() {
        whenever(flags.flags()).thenReturn(InterestFlags(true, true, false, true))
        var calls = 0
        val fetcher = object : FeedFetcher {
            override fun fetch(url: String, etag: String?, lastModified: String?): FetchResult {
                calls++
                return FetchResult(200, xml)
            }
        }

        val result = WirePickService(interests, fetcher, flags).picks(userId)

        assertTrue(result.isEmpty())
        assertEquals(0, calls)
    }

    private fun fetcher(block: () -> FetchResult) = object : FeedFetcher {
        override fun fetch(url: String, etag: String?, lastModified: String?): FetchResult = block()
    }

    private val xml = """
        <rss version="2.0"><channel><title>Google News</title>
          <item><title>Story one - Publisher</title><link>https://news.google.com/one</link><pubDate>Thu, 19 Nov 2026 00:00:00 GMT</pubDate></item>
          <item><title>Story two - Other</title><link>https://news.google.com/two</link><pubDate>Thu, 19 Nov 2026 01:00:00 GMT</pubDate></item>
          <item><title>No source</title><link>https://news.google.com/three</link><pubDate>Thu, 19 Nov 2026 02:00:00 GMT</pubDate></item>
          <item><title>Bad link - Publisher</title><link>ftp://example.com/feed</link><pubDate>Thu, 19 Nov 2026 03:00:00 GMT</pubDate></item>
          <item><title>Missing link</title><pubDate>Thu, 19 Nov 2026 04:00:00 GMT</pubDate></item>
        </channel></rss>
    """.trimIndent()
}
