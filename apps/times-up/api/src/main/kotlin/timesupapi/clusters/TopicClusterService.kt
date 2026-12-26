package timesupapi.clusters

import org.springframework.data.domain.PageRequest
import org.springframework.data.domain.Sort
import org.springframework.stereotype.Service

/** Reads learned clusters. No article text is involved. */
@Service
class TopicClusterService(
    private val clusters: TopicClusterRepo,
    private val members: TopicClusterMemberRepo,
    private val aliases: TopicClusterAliasRepo,
) {
    fun top(limit: Int): List<TopicClusterEntity> = clusters.findAll(
        PageRequest.of(0, limit.coerceIn(1, MAX_TOP_CLUSTERS), Sort.by(Sort.Direction.DESC, "growthRate")),
    ).content

    fun forArticle(articleId: String): TopicClusterEntity? =
        members.findCurrentByArticleId(articleId).firstOrNull()?.let { clusters.findById(it.clusterId).orElse(null) }

    /** Resolve a cluster id through merge-history aliases to its current id. */
    fun resolve(clusterId: String): String {
        var current = clusterId
        repeat(MAX_ALIAS_HOPS) {
            val next = aliases.findById(current).orElse(null)?.clusterId ?: return current
            if (next == current) return current
            current = next
        }
        return current
    }

    private companion object {
        const val MAX_ALIAS_HOPS = 10
        const val MAX_TOP_CLUSTERS = 100
    }
}
