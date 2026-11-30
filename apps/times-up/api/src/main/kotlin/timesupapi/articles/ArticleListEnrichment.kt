package timesupapi.articles

import timesupapi.clusters.TopicClusterMemberRepo
import timesupapi.clusters.TopicClusterRepo
import timesupapi.editions.affinityKeys
import timesupapi.feeds.AffinityId
import timesupapi.feeds.AffinityRepo
import java.time.Instant
import java.util.UUID

internal data class ClusterHead(val label: String, val growth: Double)

internal data class EnrichContext(
    val states: Map<String, ArticleStateEntity>,
    val scores: Map<String, ArticleScoreEntity>,
    val affinity: Map<String, Float>,
    val clusters: Map<String, ClusterHead>,
)

internal fun enrichContext(
    userId: UUID,
    states: ArticleStateRepo,
    scores: ArticleScoreRepo,
    affinity: AffinityRepo,
    clusterMembers: TopicClusterMemberRepo,
    clusters: TopicClusterRepo,
    rows: List<ArticleListRow>,
): EnrichContext = EnrichContext(
    states = states.findByUserIdAndArticleIdIn(userId, rows.map { it.id }).associateBy { it.articleId },
    scores = rows.map { it.id }.takeIf { it.isNotEmpty() }
        ?.let { scores.findAllById(it).associateBy { s -> s.articleId } }
        .orEmpty(),
    affinity = affinityMap(userId, affinity, rows),
    clusters = clusterInfoMap(clusterMembers, clusters, rows.map { it.id }),
)

internal fun enrichedJson(row: ArticleListRow, ctx: EnrichContext): ArticleJson {
    val cluster = ctx.clusters[row.id]
    return row.toJson(
        rowState(row, ctx),
        ctx.scores[row.id],
        cluster?.label,
        cluster?.growth,
        affinityValue(row, ctx.affinity),
    )
}

internal fun needRanked(window: List<ArticleListRow>, ctx: EnrichContext): List<ArticleListRow> {
    val now = Instant.now().toEpochMilli()
    return window.sortedWith(
        compareByDescending<ArticleListRow> {
            needScore(
                unread = ctx.states[it.id]?.read != true,
                affinity = affinityValue(it, ctx.affinity),
                clusterGrowth = ctx.clusters[it.id]?.growth ?: 0.0,
                worthy = ctx.scores[it.id]?.worthy ?: 0.0,
                interest = ctx.scores[it.id]?.interest ?: 0.0,
                publishedMs = it.publishedAt.toEpochMilli(),
                nowMs = now,
            )
        }.thenByDescending { it.publishedAt.toEpochMilli() }.thenByDescending { it.id },
    )
}

private fun affinityMap(userId: UUID, repo: AffinityRepo, rows: List<ArticleListRow>): Map<String, Float> {
    val keys = rows.flatMapTo(mutableSetOf()) { affinityKeys(it.feedId, it.domain, it.author) }
    if (keys.isEmpty()) return emptyMap()
    return repo.findAllById(keys.map { AffinityId(userId, it) }).associate { it.key to it.value }
}

private fun clusterInfoMap(
    clusterMembers: TopicClusterMemberRepo,
    clusters: TopicClusterRepo,
    articleIds: List<String>,
): Map<String, ClusterHead> {
    if (articleIds.isEmpty()) return emptyMap()
    val members = clusterMembers.findByArticleIdIn(articleIds)
    if (members.isEmpty()) return emptyMap()
    val clusterById = clusters.findAllById(members.map { it.clusterId }.toSet()).associateBy { it.id }
    val out = mutableMapOf<String, ClusterHead>()
    for (member in members) {
        val cluster = clusterById[member.clusterId] ?: continue
        val prev = out[member.articleId]
        if (prev == null ||
            cluster.growthRate > prev.growth
        ) {
            out[member.articleId] = ClusterHead(cluster.label, cluster.growthRate)
        }
    }
    return out
}

private fun rowState(row: ArticleListRow, ctx: EnrichContext): ArticleStateEntity? = ctx.states[row.id]

private fun affinityValue(article: ArticleListRow, affinityMap: Map<String, Float>): Double =
    affinityKeys(article.feedId, article.domain, article.author).sumOf { (affinityMap[it] ?: 0f).toDouble() }
