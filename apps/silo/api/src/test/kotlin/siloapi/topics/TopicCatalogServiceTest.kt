package siloapi.topics

import org.junit.jupiter.api.Test
import org.mockito.kotlin.any
import org.mockito.kotlin.mock
import org.mockito.kotlin.whenever
import org.springframework.data.domain.Pageable
import siloapi.articles.ArticleEntity
import siloapi.articles.ArticleRepo
import java.time.Clock
import java.time.Duration
import java.time.Instant
import java.time.ZoneOffset
import java.util.UUID
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class TopicCatalogServiceTest {
    private val articles: ArticleRepo = mock()
    private val service = TopicCatalogService(articles)
    private val now: Instant = Instant.parse("2026-12-18T12:00:00Z")

    init {
        service.clock = Clock.fixed(now, ZoneOffset.UTC)
    }

    private fun article(id: String, title: String, hoursAgo: Long, domain: String? = "example.test"): ArticleEntity =
        ArticleEntity(
            id = id,
            feedId = UUID.fromString("11111111-1111-1111-1111-111111111111"),
            title = title,
            domain = domain,
            publishedAt = now.minus(Duration.ofHours(hoursAgo)),
        )

    @Test
    fun groupsTopicsSeenAcrossAtLeastTwoArticles() {
        val rows = listOf(
            article("a1", "Ocean warming accelerates", 1, "one.test"),
            article("a2", "Ocean warming study released", 2, "two.test"),
            article("a3", "Unique singleton phrase", 3),
        )
        whenever(articles.findByPublishedAtGreaterThanEqualOrderByPublishedAtDesc(any(), any<Pageable>()))
            .thenReturn(rows)

        val topics = service.topics()

        val ocean = topics.first { it.topicKey == "phrase:ocean warming" }
        assertEquals("Ocean warming", ocean.label)
        assertEquals(2, ocean.articleCount)
        assertEquals(2, ocean.sourceCount)
        assertEquals(listOf("Ocean warming accelerates", "Ocean warming study released"), ocean.sampleTitles)
        assertTrue(ocean.importance > 2.0)
        assertTrue(topics.none { it.topicKey.contains("singleton") })
    }

    @Test
    fun fallsBackToFeedIdWhenDomainIsMissing() {
        val rows = listOf(
            article("a1", "Ocean warming accelerates", 1, null),
            article("a2", "Ocean warming study released", 2, null),
        )
        whenever(articles.findByPublishedAtGreaterThanEqualOrderByPublishedAtDesc(any(), any<Pageable>()))
            .thenReturn(rows)

        val ocean = service.topics().first { it.topicKey == "phrase:ocean warming" }

        assertEquals(1, ocean.sourceCount)
    }

    @Test
    fun returnsEmptyWhenNoArticles() {
        whenever(articles.findByPublishedAtGreaterThanEqualOrderByPublishedAtDesc(any(), any<Pageable>()))
            .thenReturn(emptyList())
        assertEquals(emptyList(), service.topics())
    }
}
