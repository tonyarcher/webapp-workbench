package timesupapi.discover

import org.springframework.data.domain.PageRequest
import org.springframework.http.HttpStatus
import org.springframework.stereotype.Service
import timesupapi.articles.ArticleRepo
import timesupapi.clusters.ArticleTopicRepo
import timesupapi.feeds.FeedRepo
import timesupapi.feeds.SubscriptionRepo
import timesupapi.platform.ApiException
import java.time.Instant
import java.util.UUID

private const val CANDIDATE_FEEDS: Int = 10
private const val RECENT_ARTICLES_PER_FEED: Int = 20
private const val RECOMMENDATION_LIMIT: Int = 5
private const val RECENT_WINDOW_DAYS: Long = 30
private const val SECONDS_PER_DAY: Long = 86_400L

/**
 * E2 more-like-this recommendations. Two aggregate signals, neither of
 * which resolves to a person: co-subscription counts (how many readers
 * follow both feeds) and topic overlap over each feed's recent articles.
 * Reasons name the signal in plain words.
 */
@Service
class SimilarFeedsService(
    private val subscriptions: SubscriptionRepo,
    private val articles: ArticleRepo,
    private val topics: ArticleTopicRepo,
    private val feeds: FeedRepo,
) {
    fun similar(userId: UUID, feedId: UUID, now: Instant): SimilarFeedsJson {
        val ownedFeedIds = subscriptions.findFeedIdsByUserId(userId)
        if (feedId !in ownedFeedIds) throw ApiException(HttpStatus.NOT_FOUND, "feed not found")
        val coReaders = coReaderCounts(ownedFeedIds, feedId)
        val sourceTopics = feedTopics(listOf(feedId), now)[feedId].orEmpty()
        val candidateIds = candidateIds(ownedFeedIds, feedId, coReaders.keys, sourceTopics, now)
        val candidateTopics = feedTopics(candidateIds, now)
        val byId = feeds.findAllById(candidateIds).associateBy { it.id }
        val recommendations = candidateIds.mapNotNull { candidateId ->
            val feed = byId[candidateId] ?: return@mapNotNull null
            val shared = sharedTopics(sourceTopics, candidateTopics[candidateId].orEmpty())
            SimilarFeedJson(
                feedId = candidateId.toString(),
                title = feed.title.ifBlank { feed.xmlUrl },
                xmlUrl = feed.xmlUrl,
                coReaders = coReaders[candidateId] ?: 0L,
                reasons = reasons(feed.title, coReaders[candidateId] ?: 0L, shared),
            )
        }.sortedWith(compareByDescending<SimilarFeedJson> { it.coReaders }.thenBy { it.title })
            .take(RECOMMENDATION_LIMIT)
        val sourceTitle = feeds.findById(feedId).orElse(null)?.title ?: ""
        return SimilarFeedsJson(feedId = feedId.toString(), feedTitle = sourceTitle, recommendations = recommendations)
    }

    private fun candidateIds(
        ownedFeedIds: List<UUID>,
        feedId: UUID,
        coReaderIds: Set<UUID>,
        sourceTopics: Set<String>,
        now: Instant,
    ): List<UUID> = (coReaderIds + candidateFeedsByTopic(sourceTopics, now))
        .filter { it != feedId && it !in ownedFeedIds }
        .distinct()
        .take(CANDIDATE_FEEDS)

    private fun coReaderCounts(ownedFeedIds: List<UUID>, feedId: UUID): Map<UUID, Long> {
        if (ownedFeedIds.isEmpty()) return emptyMap()
        return subscriptions.coSubscriptionCounts(ownedFeedIds)
            .filter { it.feedA == feedId || it.feedB == feedId }
            .associate { row -> (if (row.feedA == feedId) row.feedB else row.feedA) to row.readerCount }
    }

    private fun candidateFeedsByTopic(sourceTopics: Set<String>, now: Instant): List<UUID> {
        if (sourceTopics.isEmpty()) return emptyList()
        val rows = articles.recentArticleIdsByFeed(
            windowStart(now),
            PageRequest.of(
                0,
                sourceTopics.size * RECENT_ARTICLES_PER_FEED,
            ),
        )
        val articleIds = rows.map { it.articleId }
        if (articleIds.isEmpty()) return emptyList()
        val feedByArticle = rows.associate { it.articleId to it.feedId }
        return topics.findByArticleIdIn(articleIds)
            .filter { it.topicKey in sourceTopics }
            .groupingBy { feedByArticle[it.articleId] }
            .eachCount()
            .entries
            .sortedByDescending { it.value }
            .mapNotNull { it.key }
    }

    private fun feedTopics(feedIds: List<UUID>, now: Instant): Map<UUID, Set<String>> {
        if (feedIds.isEmpty()) return emptyMap()
        // One bounded query per feed: a single global page ordered by feedId
        // would let the first feed starve every later candidate of rows.
        val rows = feedIds.flatMap { feedId ->
            articles.recentArticleIdsByFeedPerFeed(
                listOf(feedId),
                windowStart(now),
                PageRequest.of(0, RECENT_ARTICLES_PER_FEED),
            )
        }
        val byArticle = topics.findByArticleIdIn(rows.map { it.articleId })
            .groupBy({ it.articleId }, { it.topicKey })
        return rows.groupBy({ it.feedId }, { byArticle[it.articleId].orEmpty() })
            .mapValues { (_, topicSets) -> topicSets.flatten().toSet() }
    }

    private fun sharedTopics(source: Set<String>, candidate: Set<String>): List<String> =
        source.intersect(candidate).sorted()

    private fun reasons(sourceTitle: String, coReaders: Long, shared: List<String>): List<String> {
        val out = mutableListOf<String>()
        if (coReaders > 0) out += "$coReaders readers also follow this feed"
        for (topic in shared.take(2)) out += "covers $topic like $sourceTitle"
        return out
    }

    private fun windowStart(now: Instant): Instant = now.minusSeconds(RECENT_WINDOW_DAYS * SECONDS_PER_DAY)
}
