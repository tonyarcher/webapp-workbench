package siloapi.articles

import org.mockito.kotlin.any
import org.mockito.kotlin.mock
import org.mockito.kotlin.whenever
import org.springframework.data.domain.Pageable
import java.time.Clock
import java.time.Instant
import java.util.UUID
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class ArticlePicksServiceTest {
    private val articles: ArticleRepo = mock()
    private val service = ArticlePicksService(articles)
    private val now: Instant = Instant.parse("2026-12-13T12:00:00Z")

    init {
        service.clock = Clock.fixed(now, java.time.ZoneOffset.UTC)
    }

    private fun article(id: String, feedId: UUID, title: String, hoursAgo: Long): ArticleEntity = ArticleEntity(
        id = id,
        feedId = feedId,
        title = title,
        publishedAt = now.minus(java.time.Duration.ofHours(hoursAgo)),
    )

    @Test
    fun termHitOutranksRecencyAlone() {
        val feed = UUID.randomUUID()
        val fresh = article("fresh", feed, "Local sports roundup", 1)
        val onTopic = article("topic", feed, "Ocean warming accelerates", 10)
        whenever(articles.findByPublishedAtGreaterThanEqualOrderByPublishedAtDesc(any(), any<Pageable>()))
            .thenReturn(listOf(fresh, onTopic))
        val result = service.picks(listOf("ocean"), emptyList(), 168, 10, 2)
        assertEquals("topic", result[0].id)
        assertEquals(listOf("ocean"), result[0].matchedTerms)
        assertEquals("term: ocean", result[0].reason)
    }

    @Test
    fun perFeedCapLimitsEachFeed() {
        val feedA = UUID.randomUUID()
        val feedB = UUID.randomUUID()
        val rows = listOf(
            article("a1", feedA, "alpha one", 1),
            article("a2", feedA, "alpha two", 2),
            article("a3", feedA, "alpha three", 3),
            article("b1", feedB, "beta one", 4),
        )
        whenever(
            articles.findByPublishedAtGreaterThanEqualOrderByPublishedAtDesc(any(), any<Pageable>()),
        ).thenReturn(rows)
        val result = service.picks(emptyList(), emptyList(), 168, 10, 1)
        assertEquals(listOf("a1", "b1"), result.map { it.id })
    }

    @Test
    fun feedFilterUsesFeedQuery() {
        val feed = UUID.randomUUID()
        whenever(
            articles.findByPublishedAtGreaterThanEqualAndFeedIdInOrderByPublishedAtDesc(any(), any(), any<Pageable>()),
        ).thenReturn(listOf(article("x1", feed, "only this feed", 2)))
        val result = service.picks(emptyList(), listOf(feed), 24, 10, 2)
        assertEquals(1, result.size)
        assertTrue(result[0].score > 0.0)
    }

    @Test
    fun phraseTermsMatchOnTokens() {
        val feed = UUID.randomUUID()
        val article = article("p1", feed, "Climate summit opens in Geneva", 2)
        whenever(articles.findByPublishedAtGreaterThanEqualOrderByPublishedAtDesc(any(), any<Pageable>()))
            .thenReturn(listOf(article))
        val result = service.picks(listOf("climate policy", "ocean warming"), emptyList(), 168, 10, 2)
        assertEquals(1, result.size)
        assertEquals(listOf("climate policy"), result[0].matchedTerms)
        assertEquals("term: climate policy", result[0].reason)
        assertEquals(listOf(PickReason(code = "term", value = "climate policy")), result[0].reasons)
    }

    @Test
    fun everyPickHasAReasonAndMaxLimitStaysBounded() {
        val feed = UUID.randomUUID()
        val rows = (1..120).map { i -> article("a$i", feed, "Story $i climate", i.toLong()) }
        whenever(articles.findByPublishedAtGreaterThanEqualOrderByPublishedAtDesc(any(), any<Pageable>()))
            .thenReturn(rows)
        val result = service.picks(listOf("climate"), emptyList(), 168, 100, 100)
        assertTrue(result.isNotEmpty())
        assertTrue(result.all { it.reasons.isNotEmpty() })
        assertTrue(result.all { it.reason.isNotBlank() })
        assertTrue(result.size <= 100)
    }

    @Test
    fun noMatchReturnsRecentReason() {
        val feed = UUID.randomUUID()
        whenever(articles.findByPublishedAtGreaterThanEqualOrderByPublishedAtDesc(any(), any<Pageable>()))
            .thenReturn(listOf(article("a1", feed, "Unrelated headline", 2)))
        val result = service.picks(listOf("climate"), emptyList(), 168, 10, 2)
        assertEquals("recent", result[0].reason)
        assertEquals(listOf(PickReason(code = "recent")), result[0].reasons)
        assertTrue(result[0].matchedTerms.isEmpty())
    }
}
