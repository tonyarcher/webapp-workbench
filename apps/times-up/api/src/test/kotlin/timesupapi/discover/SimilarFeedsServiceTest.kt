package timesupapi.discover

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.mockito.kotlin.any
import org.mockito.kotlin.eq
import org.mockito.kotlin.mock
import org.mockito.kotlin.whenever
import timesupapi.articles.ArticleEntity
import timesupapi.articles.ArticleRepo
import timesupapi.clusters.ArticleTopicEntity
import timesupapi.clusters.ArticleTopicRepo
import timesupapi.feeds.FeedEntity
import timesupapi.feeds.SubscriptionRepo
import java.time.Instant
import java.util.UUID

private class FakePairRow(override val feedA: UUID, override val feedB: UUID, override val readerCount: Long) :
    timesupapi.feeds.SubscriptionRepo.PairRow

private class FakeRecentRow(override val feedId: UUID, override val articleId: String) :
    timesupapi.articles.RecentArticleQueries.RecentArticleRow

class SimilarFeedsServiceTest {
    private val subscriptions: SubscriptionRepo = mock()
    private val articles: ArticleRepo = mock()
    private val topics: ArticleTopicRepo = mock()
    private val feedsRepo: timesupapi.feeds.FeedRepo = mock()
    private val service = SimilarFeedsService(subscriptions, articles, topics, feedsRepo)

    private val uid: UUID = UUID.randomUUID()
    private val feedA: UUID = UUID.randomUUID()
    private val feedB: UUID = UUID.randomUUID()
    private val feedC: UUID = UUID.randomUUID()
    private val feedD: UUID = UUID.randomUUID()
    private val now: Instant = Instant.parse("2026-12-08T12:00:00Z")

    private fun section(feedId: UUID, i: Int) = FakeRecentRow(feedId, "a-$feedId-$i")

    private fun article(id: String, feedId: UUID) = ArticleEntity(id = id, feedId = feedId, guid = id, title = "T $id")

    private fun stubGraph() {
        whenever(subscriptions.findFeedIdsByUserId(uid)).thenReturn(listOf(feedA, feedB))
        whenever(subscriptions.coReaderCountsFor(eq(feedA), any())).thenReturn(
            listOf(
                FakePairRow(feedC, feedA, 12),
                FakePairRow(feedD, feedA, 1),
            ),
        )
        whenever(
            articles.recentArticleIdsByFeed(any(), any()),
        ).thenReturn(listOf(FakeRecentRow(feedC, "c1"), FakeRecentRow(feedD, "d1")))
        whenever(articles.recentArticleIdsByFeedPerFeed(any(), any(), any())).thenReturn(
            listOf(
                FakeRecentRow(feedA, "a1"),
                FakeRecentRow(feedA, "a2"),
                FakeRecentRow(feedB, "b1"),
                FakeRecentRow(feedB, "b2"),
                FakeRecentRow(feedC, "c1"),
                FakeRecentRow(feedC, "c2"),
                FakeRecentRow(feedD, "d1"),
            ),
        )
    }

    private fun stubTopicsAndFeeds() {
        whenever(topics.findByArticleIdIn(any<List<String>>())).thenAnswer { invocation ->
            (invocation.getArgument<Collection<String>>(0)).mapNotNull { id ->
                when (id.removePrefix("a-").take(1)) {
                    "a" -> ArticleTopicEntity(articleId = id, topicKey = "hardware")
                    "b" -> ArticleTopicEntity(articleId = id, topicKey = "hardware")
                    "c" -> ArticleTopicEntity(articleId = id, topicKey = "hardware")
                    else -> null
                }
            }
        }
        whenever(feedsRepo.findAllById(listOf(feedC, feedD))).thenReturn(
            listOf(
                FeedEntity(id = feedC, xmlUrl = "https://c.example/feed", title = "Feed C"),
                FeedEntity(id = feedD, xmlUrl = "https://d.example/feed", title = "Feed D"),
            ),
        )
    }

    @Test
    fun ranksCoSubscribedFeedsWithReasons() {
        stubGraph()
        stubTopicsAndFeeds()

        val result = service.similar(uid, feedA, now)

        assertEquals(feedA.toString(), result.feedId)
        assertEquals(2, result.recommendations.size)
        val first = result.recommendations[0]
        assertEquals(feedC.toString(), first.feedId)
        assertEquals("Feed C", first.title)
        assertEquals(12L, first.coReaders)
        assertTrue(first.reasons.any { it.contains("also follow") }, "reason names co-readers: ${first.reasons}")
        assertTrue(first.reasons.any { it.contains("hardware") }, "reason names shared topic: ${first.reasons}")
        assertEquals(feedD.toString(), result.recommendations[1].feedId)
    }

    @Test
    fun rejectsFeedTheUserDoesNotFollow() {
        whenever(subscriptions.findFeedIdsByUserId(uid)).thenReturn(listOf(feedA))
        val error = org.junit.jupiter.api.Assertions.assertThrows(timesupapi.platform.ApiException::class.java) {
            service.similar(uid, feedD, now)
        }
        assertEquals(org.springframework.http.HttpStatus.NOT_FOUND, error.status)
    }

    @Test
    fun emptyGraphReturnsNoRecommendations() {
        whenever(subscriptions.findFeedIdsByUserId(uid)).thenReturn(listOf(feedA))
        whenever(subscriptions.coReaderCountsFor(eq(feedA), any())).thenReturn(emptyList())
        whenever(articles.recentArticleIdsByFeed(any(), any())).thenReturn(emptyList())

        val result = service.similar(uid, feedA, now)

        assertEquals(0, result.recommendations.size)
    }

    @Test
    fun topicOnlyCandidateAppearsWithZeroCoReaders() {
        whenever(subscriptions.findFeedIdsByUserId(uid)).thenReturn(listOf(feedA))
        whenever(subscriptions.coReaderCountsFor(eq(feedA), any())).thenReturn(emptyList())
        whenever(articles.recentArticleIdsByFeed(any(), any())).thenReturn(listOf(FakeRecentRow(feedC, "c1")))
        whenever(articles.recentArticleIdsByFeedPerFeed(any(), any(), any())).thenReturn(
            listOf(FakeRecentRow(feedA, "a1"), FakeRecentRow(feedC, "c1")),
        )
        whenever(topics.findByArticleIdIn(any<List<String>>())).thenAnswer { invocation ->
            (invocation.getArgument<Collection<String>>(0)).map { id ->
                ArticleTopicEntity(articleId = id, topicKey = "hardware")
            }
        }
        whenever(feedsRepo.findAllById(listOf(feedC))).thenReturn(
            listOf(FeedEntity(id = feedC, xmlUrl = "https://c.example/feed", title = "")),
        )
        whenever(feedsRepo.findById(feedA)).thenReturn(java.util.Optional.empty())

        val result = service.similar(uid, feedA, now)

        assertEquals(1, result.recommendations.size)
        assertEquals(feedC.toString(), result.recommendations[0].feedId)
        assertEquals("https://c.example/feed", result.recommendations[0].title)
        assertEquals(0L, result.recommendations[0].coReaders)
        assertEquals("", result.feedTitle)
    }

    @Test
    fun missingFeedRowIsSkippedAndSourceTitleFallsBack() {
        whenever(subscriptions.findFeedIdsByUserId(uid)).thenReturn(listOf(feedA))
        whenever(subscriptions.coReaderCountsFor(eq(feedA), any())).thenReturn(
            listOf(FakePairRow(feedC, feedA, 7)),
        )
        whenever(articles.recentArticleIdsByFeedPerFeed(any(), any(), any())).thenReturn(emptyList())
        whenever(feedsRepo.findAllById(listOf(feedC))).thenReturn(emptyList())
        whenever(feedsRepo.findById(feedA)).thenReturn(java.util.Optional.empty())

        val result = service.similar(uid, feedA, now)

        assertEquals(0, result.recommendations.size)
        assertEquals("", result.feedTitle)
    }

    private fun stubOwnedCandidates() {
        whenever(subscriptions.findFeedIdsByUserId(uid)).thenReturn(listOf(feedA, feedB))
        whenever(subscriptions.coReaderCountsFor(eq(feedA), any())).thenReturn(
            listOf(
                FakePairRow(feedB, feedA, 50),
                FakePairRow(feedC, feedA, 5),
            ),
        )
        whenever(articles.recentArticleIdsByFeed(any(), any())).thenReturn(
            listOf(FakeRecentRow(feedA, "a1"), FakeRecentRow(feedB, "b1")),
        )
        whenever(articles.recentArticleIdsByFeedPerFeed(any(), any(), any())).thenReturn(
            listOf(FakeRecentRow(feedA, "a1"), FakeRecentRow(feedB, "b1"), FakeRecentRow(feedC, "c1")),
        )
    }

    private fun stubOwnedTopicsAndFeeds() {
        whenever(topics.findByArticleIdIn(any<List<String>>())).thenAnswer { invocation ->
            (invocation.getArgument<Collection<String>>(0)).map { id ->
                ArticleTopicEntity(articleId = id, topicKey = "hardware")
            }
        }
        whenever(feedsRepo.findAllById(listOf(feedC))).thenReturn(
            listOf(FeedEntity(id = feedC, xmlUrl = "https://c.example/feed", title = "Feed C")),
        )
        whenever(feedsRepo.findById(feedA)).thenReturn(
            java.util.Optional.of(FeedEntity(id = feedA, xmlUrl = "https://a.example/feed", title = "Feed A")),
        )
    }

    @Test
    fun ownedAndSourceFeedsAreNeverRecommended() {
        stubOwnedCandidates()
        stubOwnedTopicsAndFeeds()

        val result = service.similar(uid, feedA, now)

        assertEquals(listOf(feedC.toString()), result.recommendations.map { it.feedId })
    }

    private fun stubLaterSubscriptions() {
        whenever(subscriptions.findFeedIdsByUserId(uid)).thenReturn(listOf(feedA))
        whenever(subscriptions.coReaderCountsFor(eq(feedA), any())).thenReturn(
            listOf(FakePairRow(feedC, feedA, 2), FakePairRow(feedD, feedA, 1)),
        )
    }

    private fun stubLaterArticles() {
        whenever(articles.recentArticleIdsByFeedPerFeed(any(), any(), any())).thenAnswer { invocation ->
            val ids = invocation.getArgument<Collection<UUID>>(0)
            // Partitioned semantics: every requested feed contributes rows.
            ids.flatMap { fid -> listOf(FakeRecentRow(fid, "art-$fid-1"), FakeRecentRow(fid, "art-$fid-2")) }
        }
    }

    private fun stubLaterTopicsAndFeeds() {
        whenever(topics.findByArticleIdIn(any<List<String>>())).thenAnswer { invocation ->
            (invocation.getArgument<Collection<String>>(0)).map { id ->
                ArticleTopicEntity(articleId = id, topicKey = "hardware")
            }
        }
        whenever(feedsRepo.findAllById(listOf(feedC, feedD))).thenReturn(
            listOf(
                FeedEntity(id = feedC, xmlUrl = "https://c.example/feed", title = "Feed C"),
                FeedEntity(id = feedD, xmlUrl = "https://d.example/feed", title = "Feed D"),
            ),
        )
        whenever(feedsRepo.findById(feedA)).thenReturn(
            java.util.Optional.of(FeedEntity(id = feedA, xmlUrl = "https://a.example/feed", title = "Feed A")),
        )
    }

    @Test
    fun laterCandidateFeedKeepsItsTopicOverlapDespiteBusyFirstFeed() {
        stubLaterSubscriptions()
        stubLaterArticles()
        stubLaterTopicsAndFeeds()

        val result = service.similar(uid, feedA, now)

        assertEquals(2, result.recommendations.size)
        assertTrue(
            result.recommendations.all { rec -> rec.reasons.any { it.contains("hardware") } },
            "both candidates keep topic reasons: ${result.recommendations.map { it.reasons }}",
        )
    }
}
