package timesupapi.numbers
import org.springframework.data.domain.PageRequest
import org.springframework.stereotype.Service
import timesupapi.articles.ArticleEntity
import timesupapi.articles.ArticleRepo
import timesupapi.clusters.TopicClusterMemberRepo
import timesupapi.clusters.TopicClusterRepo
import timesupapi.feeds.FeedRepo
import timesupapi.feeds.SubscriptionRepo
import timesupapi.provenance.ArticleEvidenceRepo
import java.time.Duration
import java.time.Instant
import java.util.UUID

private const val SCAN_MAX = 1000
private const val MAX_LIMIT = 200

/**
 * Numbers with receipts (M5): parsed figures from stored provenance slices
 * over subscribed feeds, plus per-cluster disagreement groups where feeds
 * cite different normalized values for the same unit. Every hit keeps the
 * provenance evidence id so the panel and this view cannot disagree.
 */
@Service
class NumbersService(
    private val articles: ArticleRepo,
    private val evidence: ArticleEvidenceRepo,
    private val subscriptions: SubscriptionRepo,
    private val feeds: FeedRepo,
    private val members: TopicClusterMemberRepo,
    private val clusters: TopicClusterRepo,
) {
    fun recent(userId: UUID, hours: Long, limit: Int, now: Instant = Instant.now()): NumbersResponseJson {
        val feedIds = subscriptions.findFeedIdsByUserId(userId)
        if (feedIds.isEmpty()) return NumbersResponseJson(emptyList(), emptyList())
        val since = now.minus(Duration.ofHours(hours.coerceIn(1, 720)))
        val found = articles.findByFeedIdInAndPublishedAtGreaterThanEqualOrderByPublishedAtDesc(
            feedIds,
            since,
            PageRequest.of(0, SCAN_MAX),
        )
        if (found.isEmpty()) return NumbersResponseJson(emptyList(), emptyList())
        val byId = found.associateBy { it.id }
        val titles = feeds.findAllById(found.map { it.feedId }.distinct()).associate { it.id!! to it.title }
        val hits = hits(found, byId, titles)
        return NumbersResponseJson(
            numbers = hits.take(limit.coerceIn(1, MAX_LIMIT)),
            disagreements = disagreements(hits, byId.keys),
        )
    }

    private fun hits(
        found: List<ArticleEntity>,
        byId: Map<String, ArticleEntity>,
        titles: Map<UUID, String>,
    ): List<NumberHitJson> {
        val figures = evidence.findByArticleIdInAndKind(found.map { it.id }, "figure")
        return figures.flatMap { slice ->
            val article = byId[slice.articleId] ?: return@flatMap emptyList()
            NumberParser.parse(slice.evidenceText).map { parsed ->
                NumberHitJson(
                    evidenceId = slice.id,
                    articleId = article.id,
                    title = article.title,
                    link = article.link,
                    feedTitle = titles[article.feedId],
                    publishedAt = article.publishedAt.toEpochMilli(),
                    raw = parsed.raw,
                    value = parsed.value,
                    unit = parsed.unit,
                    sentence = slice.evidenceText,
                )
            }
        }.sortedByDescending { it.publishedAt }
    }

    private fun disagreements(hits: List<NumberHitJson>, articleIds: Set<String>): List<DisagreementJson> {
        if (hits.isEmpty()) return emptyList()
        val clusterOf = members.findByArticleIdIn(articleIds).groupBy({ it.articleId }, { it.clusterId })
        val labels = clusterLabels(clusterOf.values.flatten().distinct())
        val grouped = hits.flatMap { hit ->
            clusterOf[hit.articleId].orEmpty().map { clusterId -> hit to (clusterId to hit.unit) }
        }.groupBy({ it.second }, { it.first })
        return grouped.entries.mapNotNull { (pair, group) -> disagreement(pair.first, pair.second, group) }
            .sortedWith(compareBy<DisagreementJson> { labels[it.clusterId] ?: it.clusterId }.thenBy { it.unit })
    }

    private fun disagreement(clusterId: String, unit: String, group: List<NumberHitJson>): DisagreementJson? {
        val byValue = group.groupBy { it.value }
        if (byValue.size < 2) return null
        val feedTitles = group.mapNotNull { it.feedTitle }.distinct()
        if (feedTitles.size < 2) return null
        val label = clusters.findById(clusterId).orElse(null)?.label ?: clusterId
        return DisagreementJson(
            clusterId = clusterId,
            label = label,
            unit = unit,
            values = byValue.entries.sortedBy { it.key }.map { (value, rows) ->
                DisagreementValueJson(
                    value = value,
                    articleIds = rows.map { it.articleId }.distinct(),
                    feedTitles = rows.mapNotNull { it.feedTitle }.distinct(),
                )
            },
        )
    }

    private fun clusterLabels(clusterIds: Collection<String>): Map<String, String> {
        if (clusterIds.isEmpty()) return emptyMap()
        return clusters.findAllById(clusterIds).associate { it.id to it.label }
    }
}
