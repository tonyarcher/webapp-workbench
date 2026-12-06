package timesupapi.numbers
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.mockito.kotlin.any
import org.mockito.kotlin.mock
import org.mockito.kotlin.never
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import timesupapi.articles.ArticleEntity
import timesupapi.articles.ArticleRepo
import timesupapi.clusters.TopicClusterEntity
import timesupapi.clusters.TopicClusterMemberEntity
import timesupapi.clusters.TopicClusterMemberRepo
import timesupapi.clusters.TopicClusterRepo
import timesupapi.feeds.FeedEntity
import timesupapi.feeds.FeedRepo
import timesupapi.feeds.SubscriptionRepo
import timesupapi.provenance.ArticleEvidenceEntity
import timesupapi.provenance.ArticleEvidenceRepo
import java.time.Instant
import java.util.Optional
import java.util.UUID

class NumbersServiceTest {
    private val articles: ArticleRepo = mock()
    private val evidence: ArticleEvidenceRepo = mock()
    private val subscriptions: SubscriptionRepo = mock()
    private val feeds: FeedRepo = mock()
    private val members: TopicClusterMemberRepo = mock()
    private val clusters: TopicClusterRepo = mock()
    private val service = NumbersService(articles, evidence, subscriptions, feeds, members, clusters)
    private val userId = UUID.randomUUID()
    private val feed1 = UUID.randomUUID()
    private val feed2 = UUID.randomUUID()
    private val now: Instant = Instant.parse("2026-12-05T12:00:00Z")

    private fun article(id: String, feedId: UUID, at: String) = ArticleEntity(
        id = id,
        feedId = feedId,
        title = "Title $id",
        link = "https://x.example/$id",
        publishedAt = Instant.parse(at),
    )

    private fun figure(id: String, articleId: String, text: String) =
        ArticleEvidenceEntity(id = id, articleId = articleId, kind = "figure", evidenceText = text)

    private fun stubInfra() {
        whenever(subscriptions.findFeedIdsByUserId(userId)).thenReturn(listOf(feed1, feed2))
        whenever(feeds.findAllById(any<Iterable<UUID>>())).thenReturn(
            listOf(
                FeedEntity(id = feed1, xmlUrl = "https://f1.example/rss", title = "Feed One"),
                FeedEntity(id = feed2, xmlUrl = "https://f2.example/rss", title = "Feed Two"),
            ),
        )
    }

    private fun stubArticlesAndEvidence() {
        stubInfra()
        val rows = listOf(
            article("a1", feed1, "2026-12-05T10:00:00Z"),
            article("a2", feed2, "2026-12-05T11:00:00Z"),
        )
        whenever(
            articles.findByFeedIdInAndPublishedAtGreaterThanEqualOrderByPublishedAtDesc(any(), any(), any()),
        ).thenReturn(rows)
        whenever(evidence.findByArticleIdInAndKind(any(), any())).thenReturn(
            listOf(
                figure("e1", "a1", "The deal is worth \$365 billion, officials said."),
                figure("e2", "a2", "TSMC corrects the \$340 billion figure in its filing."),
            ),
        )
        stubClusterMembership()
    }

    private fun stubClusterMembership() {
        whenever(members.findByArticleIdIn(any())).thenReturn(
            listOf(
                TopicClusterMemberEntity(clusterId = "topic:1", articleId = "a1"),
                TopicClusterMemberEntity(clusterId = "topic:1", articleId = "a2"),
            ),
        )
        stubClusterLabels()
    }

    private fun disagreementCluster() = TopicClusterEntity(
        id = "topic:1",
        label = "tSMC investment",
        memberCount = 2,
        growthRate = 0.5,
        firstSeen = Instant.parse("2026-12-05T10:00:00Z"),
        lastSeen = Instant.parse("2026-12-05T11:00:00Z"),
    )

    private fun stubClusterLabels() {
        val cluster = disagreementCluster()
        whenever(clusters.findAllById(any<Iterable<String>>())).thenReturn(listOf(cluster))
        whenever(clusters.findById("topic:1")).thenReturn(Optional.of(cluster))
    }

    @Test
    fun parsesFiguresAndFlagsDisagreement() {
        stubArticlesAndEvidence()

        val result = service.recent(userId, 72, 50, now)

        assertEquals(listOf("a2", "a1"), result.numbers.map { it.articleId })
        assertEquals(1, result.disagreements.size)
        val disagreement = result.disagreements.single()
        assertEquals("USD", disagreement.unit)
        assertEquals(listOf(340_000_000_000.0, 365_000_000_000.0), disagreement.values.map { it.value })
    }

    @Test
    fun sameValueEverywhereIsNoDisagreement() {
        stubInfra()
        val rows = listOf(article("a1", feed1, "2026-12-05T10:00:00Z"), article("a2", feed2, "2026-12-05T11:00:00Z"))
        whenever(
            articles.findByFeedIdInAndPublishedAtGreaterThanEqualOrderByPublishedAtDesc(any(), any(), any()),
        ).thenReturn(rows)
        whenever(evidence.findByArticleIdInAndKind(any(), any())).thenReturn(
            listOf(
                figure("e1", "a1", "The deal is worth \$365 billion, officials said."),
                figure("e2", "a2", "A \$365 billion deal was confirmed by both sides."),
            ),
        )
        whenever(members.findByArticleIdIn(any())).thenReturn(
            listOf(
                TopicClusterMemberEntity(clusterId = "topic:1", articleId = "a1"),
                TopicClusterMemberEntity(clusterId = "topic:1", articleId = "a2"),
            ),
        )
        whenever(clusters.findAllById(any<Iterable<String>>())).thenReturn(emptyList())

        val result = service.recent(userId, 72, 50, now)

        assertTrue(result.disagreements.isEmpty())
        assertEquals(2, result.numbers.size)
    }

    @Test
    fun noSubscriptionsMeansEmpty() {
        whenever(subscriptions.findFeedIdsByUserId(userId)).thenReturn(emptyList())

        val result = service.recent(userId, 72, 50, now)

        assertTrue(result.numbers.isEmpty())
        verify(
            articles,
            never(),
        ).findByFeedIdInAndPublishedAtGreaterThanEqualOrderByPublishedAtDesc(any(), any(), any())
    }

    @Test
    fun noFiguresNoDisagreements() {
        stubInfra()
        whenever(
            articles.findByFeedIdInAndPublishedAtGreaterThanEqualOrderByPublishedAtDesc(any(), any(), any()),
        ).thenReturn(listOf(article("a1", feed1, "2026-12-05T10:00:00Z")))
        whenever(evidence.findByArticleIdInAndKind(any(), any())).thenReturn(emptyList())
        whenever(members.findByArticleIdIn(any())).thenReturn(emptyList())

        val result = service.recent(userId, 72, 50, now)

        assertTrue(result.numbers.isEmpty())
        assertTrue(result.disagreements.isEmpty())
    }

    private fun stubSameFeedFigures() {
        whenever(evidence.findByArticleIdInAndKind(any(), any())).thenReturn(
            listOf(
                figure("e1", "a1", "The deal is worth \$365 billion, officials said."),
                figure("e2", "a2", "A \$340 billion deal was reported elsewhere."),
            ),
        )
        whenever(members.findByArticleIdIn(any())).thenReturn(
            listOf(
                TopicClusterMemberEntity(clusterId = "topic:1", articleId = "a1"),
                TopicClusterMemberEntity(clusterId = "topic:1", articleId = "a2"),
            ),
        )
        whenever(clusters.findAllById(any<Iterable<String>>())).thenReturn(listOf(disagreementCluster()))
        whenever(clusters.findById("topic:1")).thenReturn(Optional.of(disagreementCluster()))
    }

    @Test
    fun sameFeedTwoValuesIsNotDisagreement() {
        stubInfra()
        val rows = listOf(
            article("a1", feed1, "2026-12-05T10:00:00Z"),
            article("a2", feed1, "2026-12-05T11:00:00Z"),
        )
        whenever(
            articles.findByFeedIdInAndPublishedAtGreaterThanEqualOrderByPublishedAtDesc(any(), any(), any()),
        ).thenReturn(rows)
        stubSameFeedFigures()

        val result = service.recent(userId, 72, 50, now)

        assertEquals(2, result.numbers.size)
        assertTrue(result.disagreements.isEmpty())
    }

    @Test
    fun evidenceForUnknownArticleSkipped() {
        stubInfra()
        whenever(
            articles.findByFeedIdInAndPublishedAtGreaterThanEqualOrderByPublishedAtDesc(any(), any(), any()),
        ).thenReturn(listOf(article("a1", feed1, "2026-12-05T10:00:00Z")))
        whenever(evidence.findByArticleIdInAndKind(any(), any())).thenReturn(
            listOf(figure("e9", "ghost", "Worth \$5 billion today.")),
        )

        val result = service.recent(userId, 72, 50, now)

        assertTrue(result.numbers.isEmpty())
        assertTrue(result.disagreements.isEmpty())
    }

    private fun stubGhostCluster() {
        whenever(members.findByArticleIdIn(any())).thenReturn(
            listOf(
                TopicClusterMemberEntity(clusterId = "ghost:1", articleId = "a1"),
                TopicClusterMemberEntity(clusterId = "ghost:1", articleId = "a2"),
            ),
        )
        whenever(clusters.findAllById(any<Iterable<String>>())).thenReturn(emptyList())
        whenever(clusters.findById("ghost:1")).thenReturn(Optional.empty())
    }

    @Test
    fun disagreementLabelFallsBackToClusterId() {
        stubInfra()
        val rows = listOf(
            article("a1", feed1, "2026-12-05T10:00:00Z"),
            article("a2", feed2, "2026-12-05T11:00:00Z"),
        )
        whenever(
            articles.findByFeedIdInAndPublishedAtGreaterThanEqualOrderByPublishedAtDesc(any(), any(), any()),
        ).thenReturn(rows)
        whenever(evidence.findByArticleIdInAndKind(any(), any())).thenReturn(
            listOf(
                figure("e1", "a1", "The deal is worth \$365 billion, officials said."),
                figure("e2", "a2", "TSMC corrects the \$340 billion figure in its filing."),
            ),
        )
        stubGhostCluster()

        val result = service.recent(userId, 72, 50, now)

        assertEquals(1, result.disagreements.size)
        assertEquals("ghost:1", result.disagreements.single().label)
    }
    private fun stubMultiClusterMemberships() {
        whenever(members.findByArticleIdIn(any())).thenReturn(
            listOf(
                TopicClusterMemberEntity(clusterId = "topic:2", articleId = "a1"),
                TopicClusterMemberEntity(clusterId = "topic:1", articleId = "a1"),
                TopicClusterMemberEntity(clusterId = "topic:1", articleId = "a2"),
            ),
        )
        whenever(clusters.findAllById(any<Iterable<String>>())).thenReturn(listOf(disagreementCluster()))
        whenever(clusters.findById("topic:1")).thenReturn(Optional.of(disagreementCluster()))
    }

    @Test
    fun multiClusterArticleCountsEverywhere() {
        stubInfra()
        val rows = listOf(
            article("a1", feed1, "2026-12-05T10:00:00Z"),
            article("a2", feed2, "2026-12-05T11:00:00Z"),
        )
        whenever(
            articles.findByFeedIdInAndPublishedAtGreaterThanEqualOrderByPublishedAtDesc(any(), any(), any()),
        ).thenReturn(rows)
        whenever(evidence.findByArticleIdInAndKind(any(), any())).thenReturn(
            listOf(
                figure("e1", "a1", "The deal is worth \$365 billion, officials said."),
                figure("e2", "a2", "TSMC corrects the \$340 billion figure in its filing."),
            ),
        )
        stubMultiClusterMemberships()

        val result = service.recent(userId, 72, 50, now)

        assertEquals(1, result.disagreements.size)
        assertEquals("topic:1", result.disagreements.single().clusterId)
    }
}
