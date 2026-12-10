package timesupapi.articles

import org.springframework.stereotype.Service
import timesupapi.feeds.SubscriptionRepo
import timesupapi.interests.SourceRepo
import java.time.Instant
import java.time.ZoneId
import java.time.ZoneOffset
import java.util.UUID
import kotlin.math.ceil

private const val WORDS_PER_MINUTE: Double = 265.0

/**
 * Private mastery aggregates for one reader. Computed from server state
 * (the authoritative read flags) so the stats screen works even though the
 * client IndexedDB library is no longer populated by feed ingest. All reads
 * go through projection joins on the state table: a reader's read history
 * can exceed the bind-parameter limit of an `IN` list.
 */
@Service
class StatsService(
    private val articles: ArticleRepo,
    private val subs: SubscriptionRepo,
    private val sources: SourceRepo,
) {
    fun stats(userId: UUID, zoneParam: String = "UTC"): StatsJson {
        val zone = resolvedZone(zoneParam)
        val feedIds =
            (subs.findFeedIdsByUserId(userId) + sources.findByUserId(userId).mapNotNull { it.feedId }).distinct()
        val total = if (feedIds.isEmpty()) 0L else articles.countByFeedIdIn(feedIds)
        val readStates = articles.statsReadStates(userId)
        if (readStates.isEmpty()) return StatsJson(0, total, 0, emptyList(), emptyList())
        val ownedFeedIds = feedIds.toSet()
        val articleById = articles.statsReadArticles(userId)
            .filter { it.feedId in ownedFeedIds }
            .associateBy { it.id }
        val ownedReads = readStates.filter { it.articleId in articleById }
        if (ownedReads.isEmpty()) return StatsJson(0, total, 0, emptyList(), emptyList())
        val minutesById = articleById.mapValues { (_, article) -> minutesFor(article) }
        val topicsByArticle = articles.statsTopicsForReads(userId)
            .groupBy({ it.articleId }, { it.topicKey })
        return StatsJson(
            articlesRead = ownedReads.size.toLong(),
            articlesTotal = total,
            minutesRead = ownedReads.sumOf { minutesById[it.articleId] ?: 0L },
            topicMix = topicCounts(ownedReads.map { it.articleId }, topicsByArticle),
            monthlyRecap = monthlyRecap(ownedReads, minutesById, topicsByArticle, zone),
        )
    }

    private fun resolvedZone(zoneParam: String): ZoneId =
        if (zoneParam in ZoneId.getAvailableZoneIds()) ZoneId.of(zoneParam) else ZoneOffset.UTC

    private fun minutesFor(article: ArticleRepo.StatsArticleRow): Long {
        val words = article.bodyWords?.takeIf { it > 0 }
            ?: (article.excerpt?.takeIf { it.isNotBlank() } ?: article.summary.orEmpty())
                .trim().split(Regex("\\s+")).count { it.isNotEmpty() }
        if (words <= 0) return 0L
        return ceil(words / WORDS_PER_MINUTE).toLong().coerceAtLeast(1L)
    }

    private fun topicCounts(
        articleIds: List<String>,
        topicsByArticle: Map<String, List<String>>,
    ): List<TopicCountJson> {
        val counts = mutableMapOf<String, Long>()
        for (id in articleIds) {
            for (key in topicsByArticle[id].orEmpty()) counts[key] = (counts[key] ?: 0L) + 1L
        }
        return counts.entries
            .sortedWith(compareByDescending<Map.Entry<String, Long>> { it.value }.thenBy { it.key })
            .map { TopicCountJson(it.key, it.value) }
    }

    private fun monthlyRecap(
        ownedReads: List<ArticleRepo.StatsReadRow>,
        minutesById: Map<String, Long>,
        topicsByArticle: Map<String, List<String>>,
        zone: ZoneId,
    ): List<MonthlyRecapJson> {
        val byMonth = ownedReads.filter { it.readAt != null }
            .groupBy { state ->
                val local = (state.readAt as Instant).atZone(zone)
                "%04d-%02d".format(local.year, local.monthValue)
            }
        return byMonth.entries.sortedByDescending { it.key }.map { (month, monthStates) ->
            val topTopic = monthStates.flatMap { topicsByArticle[it.articleId].orEmpty() }
                .groupingBy { it }.eachCount().entries
                .sortedWith(compareByDescending<Map.Entry<String, Int>> { it.value }.thenBy { it.key })
                .firstOrNull()?.key
            MonthlyRecapJson(
                month = month,
                articlesRead = monthStates.size.toLong(),
                minutesRead = monthStates.sumOf { minutesById[it.articleId] ?: 0L },
                topTopic = topTopic,
            )
        }
    }
}
