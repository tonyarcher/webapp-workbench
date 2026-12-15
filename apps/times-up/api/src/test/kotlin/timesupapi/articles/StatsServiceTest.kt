package timesupapi.articles

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import org.mockito.kotlin.mock
import org.mockito.kotlin.whenever
import timesupapi.feeds.SubscriptionRepo
import timesupapi.interests.SourceRepo
import java.time.Instant
import java.util.UUID

private class FakeReadRow(override val articleId: String, readAtText: String?) : ArticleRepo.StatsReadRow {
    override val readAt: Instant? = readAtText?.let { Instant.parse(it) }
}

private class FakeArticleRow(
    override val id: String,
    override val feedId: UUID,
    override val bodyWords: Int?,
    override val excerpt: String? = null,
    override val summary: String? = null,
) : ArticleRepo.StatsArticleRow

private class FakeTopicRow(override val articleId: String, override val topicKey: String) : ArticleRepo.StatsTopicRow

class StatsServiceTest {
    private val articles: ArticleRepo = mock()
    private val subs: SubscriptionRepo = mock()
    private val sources: SourceRepo = mock()
    private val service = StatsService(articles, subs, sources)

    private fun stubReads(uid: UUID, feedA: UUID) {
        whenever(subs.findFeedIdsByUserId(uid)).thenReturn(listOf(feedA))
        whenever(sources.findByUserId(uid)).thenReturn(emptyList())
        whenever(articles.countByFeedIdIn(listOf(feedA))).thenReturn(10L)
        whenever(articles.statsReadStates(uid)).thenReturn(
            listOf(
                FakeReadRow("a1", "2026-11-01T03:00:00Z"),
                FakeReadRow("a2", "2026-11-20T10:00:00Z"),
                FakeReadRow("a3", "2026-10-05T10:00:00Z"),
                FakeReadRow("a4", null),
                FakeReadRow("ax", "2026-11-01T10:00:00Z"),
            ),
        )
    }

    private fun stubArticles(uid: UUID, feedA: UUID, feedB: UUID) {
        whenever(articles.statsReadArticles(uid)).thenReturn(
            listOf(
                FakeArticleRow("a1", feedA, 400),
                FakeArticleRow("a2", feedA, 200),
                FakeArticleRow("a3", feedA, 530),
                FakeArticleRow("a4", feedA, null, "word ".repeat(265)),
                FakeArticleRow("ax", feedB, 400),
            ),
        )
    }

    private fun stubTopics(uid: UUID) {
        whenever(articles.statsTopicsForReads(uid)).thenReturn(
            listOf(
                FakeTopicRow("a1", "world"),
                FakeTopicRow("a2", "world"),
                FakeTopicRow("a3", "tech"),
                FakeTopicRow("a4", "world"),
            ),
        )
    }

    @Test
    fun aggregatesReadsMinutesTopicsAndMonths() {
        val uid = UUID.randomUUID()
        val feedA = UUID.randomUUID()
        val feedB = UUID.randomUUID()
        stubReads(uid, feedA)
        stubArticles(uid, feedA, feedB)
        stubTopics(uid)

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
    fun invalidZoneFallsBackToUtcMonths() {
        val uid = UUID.randomUUID()
        val feedA = UUID.randomUUID()
        stubReads(uid, feedA)
        stubArticles(uid, feedA, UUID.randomUUID())
        stubTopics(uid)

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
        whenever(articles.statsReadStates(uid)).thenReturn(listOf(FakeReadRow("a9", "2026-11-02T10:00:00Z")))
        whenever(articles.statsReadArticles(uid)).thenReturn(listOf(FakeArticleRow("a9", feedA, null)))
        whenever(articles.statsTopicsForReads(uid)).thenReturn(emptyList())

        val stats = service.stats(uid)

        assertEquals(1L, stats.articlesRead)
        assertEquals(0L, stats.minutesRead)
        assertEquals(0L, stats.monthlyRecap[0].minutesRead)
        assertEquals(null, stats.monthlyRecap[0].topTopic)
    }

    @Test
    fun minutesDeriveFromSummaryWhenExcerptMissingOrBlank() {
        val uid = UUID.randomUUID()
        val feedA = UUID.randomUUID()
        whenever(subs.findFeedIdsByUserId(uid)).thenReturn(listOf(feedA))
        whenever(sources.findByUserId(uid)).thenReturn(emptyList())
        whenever(articles.countByFeedIdIn(listOf(feedA))).thenReturn(3L)
        whenever(articles.statsReadStates(uid)).thenReturn(
            listOf(
                FakeReadRow("a1", "2026-11-02T10:00:00Z"),
                FakeReadRow("a2", "2026-11-03T10:00:00Z"),
                FakeReadRow("a3", "2026-11-04T10:00:00Z"),
            ),
        )
        whenever(articles.statsReadArticles(uid)).thenReturn(
            listOf(
                // Summary-only: 400 words at 200 wpm = 2 minutes.
                FakeArticleRow("a1", feedA, null, null, "word ".repeat(400)),
                // Blank excerpt falls through to summary: 100 words = 1 minute.
                FakeArticleRow("a2", feedA, null, "  ", "word ".repeat(100)),
                // bodyWords present but zero falls through to excerpt (5 words -> 1 min floor).
                FakeArticleRow("a3", feedA, 0, "five word excerpt here now"),
            ),
        )
        whenever(articles.statsTopicsForReads(uid)).thenReturn(emptyList())

        val stats = service.stats(uid)

        assertEquals(4L, stats.minutesRead)
    }

    @Test
    fun emptyLibraryAggregatesToZeroes() {
        val uid = UUID.randomUUID()
        whenever(subs.findFeedIdsByUserId(uid)).thenReturn(emptyList())
        whenever(sources.findByUserId(uid)).thenReturn(emptyList())
        whenever(articles.statsReadStates(uid)).thenReturn(emptyList())

        val stats = service.stats(uid)

        assertEquals(0L, stats.articlesRead)
        assertEquals(0L, stats.articlesTotal)
        assertEquals(0L, stats.minutesRead)
        assertEquals(0, stats.monthlyRecap.size)
    }
}
