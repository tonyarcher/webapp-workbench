package timesupapi.clusters
import org.springframework.data.domain.PageRequest
import org.springframework.http.HttpStatus
import org.springframework.stereotype.Service
import timesupapi.feeds.FeedRepo
import timesupapi.feeds.SubscriptionRepo
import timesupapi.platform.ApiException
import timesupapi.platform.domainOf
import java.util.UUID

private const val SCAN_MAX = 600
private const val MAX_ALIAS_HOPS = 10
private const val MULTI_FEED_MIN = 2

/**
 * Perspective spectrum (M1): visible cluster pieces by outlet, with wire
 * copies folded into their canonical piece, opinion labeled by URL section,
 * and the canonical primary publisher (domain matching the shared
 * normLink host) pinned first. Labels attach to pieces, never to people.
 * Labeling rules live in SpectrumLabeling.kt (mirrors client dedup keys).
 */
@Service
class SpectrumService(
    private val clusters: TopicClusterRepo,
    private val members: TopicClusterMemberRepo,
    private val subscriptions: SubscriptionRepo,
    private val aliases: TopicClusterAliasRepo,
    private val feeds: FeedRepo,
) {
    fun spectrum(clusterId: String, userId: UUID): SpectrumJson {
        val cluster = clusters.findById(resolve(clusterId)).orElseThrow {
            ApiException(HttpStatus.NOT_FOUND, "Cluster not found")
        }
        val rows = visibleRows(cluster.id, subscriptions.findFeedIdsByUserId(userId))
        val titles = feeds.findAllById(rows.map { it.feedId }.distinct()).associate { it.id!! to it.title }
        return SpectrumJson(cluster.toJson(), outlets(rows, titles), pieces(rows, titles))
    }

    private fun visibleRows(clusterId: String, feedIds: List<UUID>): List<TopicClusterMemberRepo.StorylineRow> {
        if (feedIds.isEmpty()) return emptyList()
        return members.findStorylineRows(clusterId, feedIds, PageRequest.of(0, SCAN_MAX))
    }

    private fun outlets(
        rows: List<TopicClusterMemberRepo.StorylineRow>,
        titles: Map<UUID, String>,
    ): List<SpectrumOutletJson> {
        if (rows.isEmpty()) return emptyList()
        return rows.groupBy { it.feedId }.entries
            .sortedByDescending { it.value.size }
            .map { (feedId, group) ->
                SpectrumOutletJson(
                    feedId = feedId.toString(),
                    feedTitle = titles[feedId],
                    domain = domainOf(group.first().link),
                    count = group.size,
                    share = group.size.toDouble() / rows.size.toDouble(),
                )
            }
    }

    private fun pieces(
        rows: List<TopicClusterMemberRepo.StorylineRow>,
        titles: Map<UUID, String>,
    ): List<SpectrumPieceJson> {
        val groups = rows.groupBy { dedupKey(it) }
        val canonicalByKey = groups.mapValues { (_, group) -> canonicalOf(group) }
        val multiFeedKeys = groups.filterValues { group ->
            group.map { it.feedId }.distinct().size >= MULTI_FEED_MIN
        }.keys
        val built = rows.map { row ->
            toPiece(
                row,
                titles[row.feedId],
                canonicalByKey[dedupKey(row)],
                dedupKey(row) in multiFeedKeys,
            )
        }
        return built.sortedWith(pieceComparator())
    }

    private fun toPiece(
        row: TopicClusterMemberRepo.StorylineRow,
        feedTitle: String?,
        canonical: TopicClusterMemberRepo.StorylineRow?,
        multiFeed: Boolean,
    ): SpectrumPieceJson {
        val label = spectrumLabel(row, canonical, multiFeed)
        return SpectrumPieceJson(
            articleId = row.id,
            title = row.title,
            link = row.link,
            feedTitle = feedTitle,
            domain = domainOf(row.link),
            publishedAt = row.publishedAt.toEpochMilli(),
            label = label,
            canonicalId = if (label == "wire") canonical?.id else null,
        )
    }

    private fun resolve(clusterId: String): String {
        var current = clusterId
        repeat(MAX_ALIAS_HOPS) {
            val next = aliases.findById(current).orElse(null)?.clusterId ?: return current
            if (next == current) return current
            current = next
        }
        return current
    }

    private fun TopicClusterEntity.toJson() = TopicClusterJson(
        id,
        label,
        memberCount,
        growthRate,
        firstSeen.toEpochMilli(),
        lastSeen.toEpochMilli(),
    )
}
