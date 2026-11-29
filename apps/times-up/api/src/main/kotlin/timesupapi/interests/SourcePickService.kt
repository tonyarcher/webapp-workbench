package timesupapi.interests

import org.springframework.data.domain.PageRequest
import org.springframework.stereotype.Service
import timesupapi.articles.ArticlePickRepo
import java.time.Clock
import java.time.Duration
import java.time.Instant
import java.util.Locale
import java.util.UUID

data class SourcePick(
    val articleId: String,
    val title: String,
    val sourceLabel: String,
    val score: Double,
    val publishedAt: Long,
)

/** A small, ranked sample from approved source feeds. No user subscription is created. */
@Service
class SourcePickService(
    private val sources: SourceRepo,
    private val interests: InterestRepo,
    private val articles: ArticlePickRepo,
) {
    internal var clock: Clock = Clock.systemUTC()

    fun picks(userId: UUID, limit: Int = 10): List<SourcePick> {
        val sourceRows = sources.findByUserId(userId).filter { it.feedId != null && it.skippedAt == null }
        if (sourceRows.isEmpty()) return emptyList()
        val feedSources = sourceRows.mapNotNull { row -> row.feedId?.let { it to row.label } }.toMap()
        val now = clock.instant()
        val since = now.minus(Duration.ofDays(7))
        val candidates = articles.findRecentByFeedIds(feedSources.keys, since, PageRequest.of(0, 100))
        val labels = interests.findByUserIdAndEnabled(userId, true).map { it.label.lowercase(Locale.ROOT) }
        val perSource = mutableMapOf<UUID, Int>()
        return candidates.asSequence()
            .sortedByDescending { it.publishedAt }
            .mapNotNull { article ->
                val count = perSource[article.feedId] ?: 0
                if (count >= MAX_PER_SOURCE) {
                    null
                } else {
                    perSource[article.feedId] = count + 1
                    pick(article, feedSources[article.feedId], labels, now, since)
                }
            }
            .sortedByDescending { it.score }
            .take(limit.coerceAtLeast(0))
            .toList()
    }

    private fun pick(
        article: timesupapi.articles.ArticleEntity,
        sourceLabel: String?,
        interests: List<String>,
        now: Instant,
        since: Instant,
    ): SourcePick? {
        val label = sourceLabel ?: return null
        val windowMs = (now.toEpochMilli() - since.toEpochMilli()).coerceAtLeast(1L)
        val ageMs = (now.toEpochMilli() - article.publishedAt.toEpochMilli()).coerceAtLeast(0L)
        val recency = 1.0 - ageMs.toDouble() / windowMs
        val title = article.title.lowercase(Locale.ROOT)
        val overlap = interests.count { title.contains(it) }.coerceAtMost(MAX_INTEREST_HITS)
        val heat = (article.hot.toDouble() / HOT_SCALE).coerceIn(0.0, 1.0)
        val score = recency + overlap * INTEREST_WEIGHT + heat * HOT_WEIGHT
        return SourcePick(article.id, article.title, label, score, article.publishedAt.toEpochMilli())
    }

    private companion object {
        const val MAX_PER_SOURCE = 2
        const val MAX_INTEREST_HITS = 3
        const val HOT_SCALE = 10_000.0
        const val INTEREST_WEIGHT = 0.2
        const val HOT_WEIGHT = 0.1
    }
}
