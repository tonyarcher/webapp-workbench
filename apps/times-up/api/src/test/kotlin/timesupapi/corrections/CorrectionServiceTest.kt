package timesupapi.corrections
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.mockito.kotlin.any
import org.mockito.kotlin.never
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import timesupapi.articles.ArticleEntity
import timesupapi.articles.ArticleRepo
import timesupapi.feeds.FeedEntity
import timesupapi.feeds.FeedRepo
import java.time.Instant
import java.util.UUID

class CorrectionServiceTest {
    private val articles = org.mockito.kotlin.mock<ArticleRepo>()
    private val feeds = org.mockito.kotlin.mock<FeedRepo>()
    private val service = CorrectionService(articles, feeds)
    private val feedId = UUID.randomUUID()
    private val now: Instant = Instant.ofEpochMilli(10_000_000)

    private fun article(id: String, title: String, summary: String? = null) = ArticleEntity(
        id = id,
        feedId = feedId,
        title = title,
        summary = summary,
        publishedAt = now.minusSeconds(3600),
    )

    private fun stubFeed() {
        whenever(feeds.findAllById(any<Iterable<UUID>>())).thenReturn(
            listOf(FeedEntity(id = feedId, xmlUrl = "https://f.example/rss", title = "Daily")),
        )
    }

    @Test
    fun recentMapsHitsAndDropsMisses() {
        stubFeed()
        whenever(
            articles.findByFeedIdInAndPublishedAtGreaterThanEqualOrderByPublishedAtDesc(
                any(),
                any(),
                any(),
            ),
        ).thenReturn(
            listOf(
                article("a1", "City retracts claim"),
                article("a2", "Plain story", summary = "Nothing to flag here."),
                article("a3", "Turnout", summary = "Correction: the figure was 42."),
            ),
        )
        val rows = service.recent(listOf(feedId), 72, 50, now)
        assertEquals(listOf("a1", "a3"), rows.map { it.articleId })
        assertEquals("retraction", rows[0].kind)
        assertEquals("correction", rows[1].kind)
        assertEquals("Daily", rows[0].feedTitle)
    }

    @Test
    fun recentRespectsLimit() {
        stubFeed()
        whenever(
            articles.findByFeedIdInAndPublishedAtGreaterThanEqualOrderByPublishedAtDesc(
                any(),
                any(),
                any(),
            ),
        ).thenReturn(listOf(article("a1", "Update: one"), article("a2", "Update: two")))
        val rows = service.recent(listOf(feedId), 72, 1, now)
        assertEquals(1, rows.size)
        assertTrue(rows[0].kind == "update")
    }

    @Test
    fun emptyFeedsShortCircuits() {
        val rows = service.recent(emptyList(), 72, 50, now)
        assertTrue(rows.isEmpty())
        verify(articles, never()).findByFeedIdInAndPublishedAtGreaterThanEqualOrderByPublishedAtDesc(
            any(),
            any(),
            any(),
        )
    }

    @Test
    fun noRecentRowsReturnsEmptyWithoutFeedLookup() {
        whenever(
            articles.findByFeedIdInAndPublishedAtGreaterThanEqualOrderByPublishedAtDesc(
                any(),
                any(),
                any(),
            ),
        ).thenReturn(emptyList())
        assertTrue(service.recent(listOf(feedId), 72, 50, now).isEmpty())
    }
}
