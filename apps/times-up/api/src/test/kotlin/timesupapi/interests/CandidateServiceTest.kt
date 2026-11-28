package timesupapi.interests

import org.junit.jupiter.api.Test
import org.mockito.kotlin.mock
import org.mockito.kotlin.whenever
import timesupapi.scrape.DiscoveredFeed
import timesupapi.scrape.DiscoveryResult
import timesupapi.scrape.FeedDiscoveryService
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class CandidateServiceTest {
    private val discovery: FeedDiscoveryService = mock()
    private val service = CandidateService(discovery)

    @Test
    fun `maps discovered feeds without creating subscriptions`() {
        whenever(discovery.discover("https://reuters.com")).thenReturn(
            DiscoveryResult(
                baseUrl = "https://reuters.com",
                siteTitle = "Reuters",
                feeds = listOf(
                    DiscoveredFeed(
                        url = "https://reuters.com/feed",
                        title = "Reuters",
                        type = "rss",
                        source = "alternate",
                        confidence = 0.9f,
                        recentTitles = listOf("One", "Two"),
                        lastPublished = 123L,
                    ),
                ),
            ),
        )
        val source = SourceEntity(label = "Reuters", key = "reuters", host = "reuters.com", resolved = true)

        val result = service.forSource(source)

        assertEquals("reuters.com", result.host)
        assertEquals(1, result.feeds.size)
        assertEquals(listOf("One", "Two"), result.feeds[0].recentTitles)
        assertEquals(123L, result.feeds[0].lastPublished)
    }

    @Test
    fun `unresolved source returns no candidates`() {
        val result = service.forSource(SourceEntity(label = "Reuters", key = "reuters"))
        assertTrue(result.feeds.isEmpty())
        assertEquals(null, result.host)
    }
}
