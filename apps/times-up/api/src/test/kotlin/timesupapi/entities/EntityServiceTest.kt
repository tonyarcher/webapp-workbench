package timesupapi.entities
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.assertThrows
import org.mockito.kotlin.any
import org.mockito.kotlin.eq
import org.mockito.kotlin.mock
import org.mockito.kotlin.whenever
import org.springframework.http.HttpStatus
import timesupapi.articles.ArticleEntity
import timesupapi.clusters.ArticleTopicEntity
import timesupapi.clusters.ArticleTopicRepo
import timesupapi.clusters.TopicClusterEntity
import timesupapi.clusters.TopicClusterMemberEntity
import timesupapi.clusters.TopicClusterMemberRepo
import timesupapi.clusters.TopicClusterRepo
import timesupapi.feeds.FeedEntity
import timesupapi.feeds.FeedRepo
import timesupapi.feeds.SubscriptionRepo
import timesupapi.platform.ApiException
import java.time.Instant
import java.util.Optional
import java.util.UUID
import kotlin.test.Test

class EntityServiceTest {
    private val articles: EntityArticleRepo = mock()
    private val topics: ArticleTopicRepo = mock()
    private val feeds: FeedRepo = mock()
    private val clusters: TopicClusterRepo = mock()
    private val members: TopicClusterMemberRepo = mock()
    private val subscriptions: SubscriptionRepo = mock()
    private val mutes: EntityMuteRepo = mock()
    private val service = EntityService(articles, topics, feeds, clusters, members, subscriptions, mutes)
    private val userId = UUID.randomUUID()
    private val feed1 = UUID.randomUUID()
    private val feed2 = UUID.randomUUID()

    private fun authorRow(author: String, cnt: Long): EntityArticleRepo.AuthorCount {
        val row: EntityArticleRepo.AuthorCount = mock()
        whenever(row.author).thenReturn(author)
        whenever(row.cnt).thenReturn(cnt)
        whenever(row.sources).thenReturn(2L)
        whenever(row.firstSeen).thenReturn(Instant.parse("2026-11-15T10:00:00Z"))
        whenever(row.lastSeen).thenReturn(Instant.parse("2026-12-03T10:00:00Z"))
        return row
    }

    private fun topicRow(key: String, cnt: Long): ArticleTopicRepo.TopicCountFull {
        val row: ArticleTopicRepo.TopicCountFull = mock()
        whenever(row.topicKey).thenReturn(key)
        whenever(row.cnt).thenReturn(cnt)
        whenever(row.sources).thenReturn(3L)
        whenever(row.firstSeen).thenReturn(Instant.parse("2026-11-15T10:00:00Z"))
        whenever(row.lastSeen).thenReturn(Instant.parse("2026-12-03T10:00:00Z"))
        return row
    }

    private fun article(id: String, feedId: UUID, at: String, hot: Float = 0f) = ArticleEntity(
        id = id,
        feedId = feedId,
        title = "Title $id",
        publishedAt = Instant.parse(at),
        hot = hot,
    )

    private fun stubFeeds() {
        whenever(subscriptions.findFeedIdsByUserId(userId)).thenReturn(listOf(feed1, feed2))
        whenever(feeds.findAllById(any<Iterable<UUID>>())).thenReturn(
            listOf(
                FeedEntity(id = feed1, xmlUrl = "https://f1.example/rss", title = "Feed One"),
                FeedEntity(id = feed2, xmlUrl = "https://f2.example/rss", title = "Feed Two"),
            ),
        )
    }

    @Test
    fun indexMapsAuthorsAndTopicsExcludingForgotten() {
        whenever(subscriptions.findFeedIdsByUserId(userId)).thenReturn(listOf(feed1, feed2))
        whenever(mutes.findByUserId(userId)).thenReturn(
            listOf(
                EntityMuteEntity(userId = userId, entityKey = "author:Gone Author", forgotten = true),
                EntityMuteEntity(userId = userId, entityKey = "topic:quiet topic", forgotten = false),
            ),
        )
        val authorRows = listOf(authorRow("Ada Lovelace", 7), authorRow("Gone Author", 9))
        whenever(articles.authorCounts(any(), any(), any())).thenReturn(authorRows)
        val topicRows = listOf(topicRow("phrase:batteries", 20), topicRow("phrase:quiet topic", 12))
        whenever(topics.topicCounts(any(), any(), any())).thenReturn(topicRows)

        val result = service.index(userId, 50)

        assertEquals(
            listOf("topic:batteries", "topic:quiet topic", "author:Ada Lovelace"),
            result.entities.map {
                it.key
            },
        )
        assertEquals(true, result.entities[1].muted)
        assertEquals(false, result.entities[2].muted)
    }

    @Test
    fun dossierAuthorBuildsTimelineAndRelated() {
        stubFeeds()
        whenever(mutes.findById(any<EntityMuteId>())).thenReturn(Optional.empty())
        val found = listOf(
            article("a3", feed2, "2026-12-03T10:00:00Z", hot = 9f),
            article("a2", feed1, "2026-12-02T10:00:00Z", hot = 1f),
            article("a1", feed1, "2026-11-15T10:00:00Z", hot = 5f),
        )
        whenever(articles.findByFeedIdInAndAuthorOrderByPublishedAtDesc(any(), any(), any())).thenReturn(found)
        stubDossierRelated(found.map { it.id })
        stubDossierStats()

        val result = service.dossier(userId, "author:Ada Lovelace")

        assertEquals(3, result.mentionCount)
        assertEquals(listOf("a3", "a1", "a2"), result.keyStories.map { it.articleId })
        assertEquals(listOf("2026-11", "2026-12"), result.mentionsByMonth.map { it.month })
        assertEquals(listOf(1, 2), result.mentionsByMonth.map { it.count })
        assertTrue(result.related.any { it.key == "author:Ben Bitdiddle" })
        assertTrue(result.related.any { it.key == "topic:batteries" })
        assertEquals(listOf("What happens next with battery plant?"), result.openQuestions)
    }

    private fun stubDossierStats() {
        val stats: EntityArticleRepo.AuthorStats = mock()
        whenever(stats.cnt).thenReturn(3L)
        whenever(stats.sources).thenReturn(2L)
        whenever(stats.firstSeen).thenReturn(Instant.parse("2026-11-15T10:00:00Z"))
        whenever(stats.lastSeen).thenReturn(Instant.parse("2026-12-03T10:00:00Z"))
        whenever(articles.authorStats(any(), any())).thenReturn(stats)
        val nov: EntityArticleRepo.MonthCount = mock()
        whenever(nov.yr).thenReturn(2026)
        whenever(nov.mo).thenReturn(11)
        whenever(nov.cnt).thenReturn(1L)
        val dec: EntityArticleRepo.MonthCount = mock()
        whenever(dec.yr).thenReturn(2026)
        whenever(dec.mo).thenReturn(12)
        whenever(dec.cnt).thenReturn(2L)
        whenever(articles.authorMonths(any(), any())).thenReturn(listOf(nov, dec))
    }

    private fun stubDossierRelated(ids: List<String>) {
        val topicCount: ArticleTopicRepo.TopicCount = mock()
        whenever(topicCount.topicKey).thenReturn("phrase:batteries")
        whenever(topicCount.cnt).thenReturn(3L)
        whenever(topics.countByArticleIdIn(eq(ids), any())).thenReturn(listOf(topicCount))
        whenever(topics.findByArticleIdIn(ids)).thenReturn(
            listOf(ArticleTopicEntity(articleId = "a1", topicKey = "phrase:batteries")),
        )
        val relatedAuthorRows = listOf(authorRow("Ada Lovelace", 7), authorRow("Ben Bitdiddle", 4))
        whenever(articles.authorCountsByTopicKeys(any(), any(), any())).thenReturn(relatedAuthorRows)
        stubRelatedClusters(ids)
    }

    private fun stubRelatedClusters(ids: List<String>) {
        whenever(members.findByArticleIdIn(ids)).thenReturn(
            listOf(TopicClusterMemberEntity(clusterId = "topic:9", articleId = "a1")),
        )
        whenever(clusters.findAllById(any<Iterable<String>>())).thenReturn(
            listOf(
                TopicClusterEntity(
                    id = "topic:9",
                    label = "battery plant",
                    memberCount = 8,
                    growthRate = 0.5,
                    firstSeen = Instant.parse("2026-11-15T10:00:00Z"),
                    lastSeen = Instant.parse("2026-12-03T10:00:00Z"),
                ),
            ),
        )
    }

    @Test
    fun forgottenDossierIs404() {
        val forgotten = EntityMuteEntity(userId = userId, entityKey = "author:Gone Author", forgotten = true)
        whenever(mutes.findById(any<EntityMuteId>())).thenReturn(Optional.of(forgotten))

        val err = assertThrows<ApiException> { service.dossier(userId, "author:Gone Author") }

        assertEquals(HttpStatus.NOT_FOUND, err.status)
    }

    @Test
    fun unknownTopicDossierIs404() {
        stubFeeds()
        whenever(mutes.findById(any<EntityMuteId>())).thenReturn(Optional.empty())
        whenever(topics.articlesByTopic(any(), any(), any())).thenReturn(emptyList())
        val zeroStats: ArticleTopicRepo.TopicStats = mock()
        whenever(zeroStats.cnt).thenReturn(0L)
        whenever(zeroStats.firstSeen).thenReturn(null)
        whenever(zeroStats.lastSeen).thenReturn(null)
        whenever(topics.topicStats(any(), any())).thenReturn(zeroStats)

        val err = assertThrows<ApiException> { service.dossier(userId, "topic:nothing here") }

        assertEquals(HttpStatus.NOT_FOUND, err.status)
    }
}
