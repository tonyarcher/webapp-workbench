package timesupapi.articles

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import org.mockito.kotlin.mock
import org.mockito.kotlin.whenever
import timesupapi.clusters.ArticleTopicEntity
import timesupapi.clusters.ArticleTopicRepo
import timesupapi.feeds.SubscriptionRepo
import timesupapi.interests.SourceRepo
import java.time.Instant
import java.util.UUID

class StatsServiceTest {
    private val states: ArticleStateRepo = mock()
    private val articles: ArticleRepo = mock()
    private val topics: ArticleTopicRepo = mock()
    private val subs: SubscriptionRepo = mock()
    private val sources: SourceRepo = mock()
    private val service = StatsService(states, articles, topics, subs, sources)

    private fun article(id: String, feedId: UUID, words: Int?, excerpt: String? = null): ArticleEntity =
        ArticleEntity(id = id, feedId = feedId, guid = id, title = id, bodyWords = words, excerpt = excerpt)

    private fun read(id: String, readAt: String?): ArticleStateEntity =
        ArticleStateEntity(userId = UUID(0, 0), articleId = id, read = true, readAt = readAt?.let { Instant.parse(it) })

    private fun stubReads(uid: UUID, feedA: UUID) {
        whenever(subs.findFeedIdsByUserId(uid)).thenReturn(listOf(feedA))
        whenever(sources.findByUserId(uid)).thenReturn(emptyList())
        whenever(articles.countByFeedIdIn(listOf(feedA))).thenReturn(10L)
        whenever(states.findByUserIdAndReadTrue(uid)).thenReturn(
            listOf(
                read("a1", "2026-11-01T03:00:00Z"),
                read("a2", "2026-11-20T10:00:00Z"),
                read("a3", "2026-10-05T10:00:00Z"),
                read("a4", null),
                read("ax", "2026-11-01T10:00:00Z"),
            ),
        )
    }

    private fun stubArticles(feedA: UUID, feedB: UUID) {
        whenever(articles.findAllById(listOf("a1", "a2", "a3", "a4", "ax"))).thenReturn(
            listOf(
                article("a1", feedA, 400),
                article("a2", feedA, 200),
                article("a3", feedA, 530),
                article("a4", feedA, null, "word ".repeat(265)),
                article("ax", feedB, 400),
            ),
        )
    }

    private fun stubTopics() {
        whenever(topics.findByArticleIdIn(listOf("a1", "a2", "a3", "a4"))).thenReturn(
            listOf(
                ArticleTopicEntity(articleId = "a1", topicKey = "world"),
                ArticleTopicEntity(articleId = "a2", topicKey = "world"),
                ArticleTopicEntity(articleId = "a3", topicKey = "tech"),
                ArticleTopicEntity(articleId = "a4", topicKey = "world"),
            ),
        )
    }

    @Test
    fun aggregatesReadsMinutesTopicsAndMonths() {
        val uid = UUID.randomUUID()
        val feedA = UUID.randomUUID()
        val feedB = UUID.randomUUID()
        stubReads(uid, feedA)
        stubArticles(feedA, feedB)
        stubTopics()

        val stats = service.stats(uid, "America/New_York")

        assertEquals(4L, stats.articlesRead)
        assertEquals(10L, stats.articlesTotal)
        assertEquals(6L, stats.minutesRead)
        assertEquals(listOf("world" to 3L, "tech" to 1L), stats.topicMix.map { it.topic to it.count })
        assertEquals(listOf("2026-11", "2026-10"), stats.monthlyRecap.map { it.month })
        assertEquals(1L, stats.monthlyRecap[0].articlesRead)
        assertEquals(1L, stats.monthlyRecap[0].minutesRead)
        assertEquals("world", stats.monthlyRecap[0].topTopic)
        assertEquals(2L, stats.monthlyRecap[1].articlesRead)
        assertEquals(4L, stats.monthlyRecap[1].minutesRead)
        assertEquals("tech", stats.monthlyRecap[1].topTopic)
    }

    @Test
    fun emptyLibraryAggregatesToZeroes() {
        val uid = UUID.randomUUID()
        whenever(subs.findFeedIdsByUserId(uid)).thenReturn(emptyList())
        whenever(sources.findByUserId(uid)).thenReturn(emptyList())
        whenever(states.findByUserIdAndReadTrue(uid)).thenReturn(emptyList())

        val stats = service.stats(uid)

        assertEquals(0L, stats.articlesRead)
        assertEquals(0L, stats.articlesTotal)
        assertEquals(0L, stats.minutesRead)
        assertEquals(0, stats.monthlyRecap.size)
    }

    @Test
    fun invalidZoneFallsBackToUtcMonths() {
        val uid = UUID.randomUUID()
        val feedA = UUID.randomUUID()
        stubReads(uid, feedA)
        stubArticles(feedA, UUID.randomUUID())
        stubTopics()

        val stats = service.stats(uid, "Not/AZone")

        assertEquals(2L, stats.monthlyRecap[0].articlesRead)
        assertEquals(3L, stats.monthlyRecap[0].minutesRead)
    }

    @Test
    fun articleWithoutWordsCountsZeroMinutes() {
        val uid = UUID.randomUUID()
        val feedA = UUID.randomUUID()
        whenever(subs.findFeedIdsByUserId(uid)).thenReturn(listOf(feedA))
        whenever(sources.findByUserId(uid)).thenReturn(emptyList())
        whenever(articles.countByFeedIdIn(listOf(feedA))).thenReturn(1L)
        whenever(states.findByUserIdAndReadTrue(uid)).thenReturn(listOf(read("a9", "2026-11-02T10:00:00Z")))
        whenever(articles.findAllById(listOf("a9"))).thenReturn(listOf(article("a9", feedA, null)))
        whenever(topics.findByArticleIdIn(listOf("a9"))).thenReturn(emptyList())

        val stats = service.stats(uid)

        assertEquals(1L, stats.articlesRead)
        assertEquals(0L, stats.minutesRead)
        assertEquals(0L, stats.monthlyRecap[0].minutesRead)
        assertEquals(null, stats.monthlyRecap[0].topTopic)
    }
}
