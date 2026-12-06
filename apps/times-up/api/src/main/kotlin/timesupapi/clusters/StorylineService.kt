package timesupapi.clusters
import org.springframework.data.domain.PageRequest
import org.springframework.http.HttpStatus
import org.springframework.stereotype.Service
import timesupapi.feeds.FeedRepo
import timesupapi.feeds.SubscriptionRepo
import timesupapi.platform.ApiException
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset
import java.util.UUID

private const val SCAN_MAX = 600
private const val SUMMARY_CAP = 240
private const val RECENT_COUNT = 3
private const val MAX_ALIAS_HOPS = 10

/**
 * Storyline assembly (L1): key updates are the origin row, the first row
 * from each new source, and the hottest row of each day — deterministic,
 * no model call. Where-this-stands-now cites the hottest recent rows.
 */
@Service
class StorylineService(
    private val clusters: TopicClusterRepo,
    private val members: TopicClusterMemberRepo,
    private val subscriptions: SubscriptionRepo,
    private val aliases: TopicClusterAliasRepo,
    private val feeds: FeedRepo,
) {
    fun storyline(clusterId: String, userId: UUID): StorylineJson {
        val cluster = clusters.findById(resolve(clusterId)).orElseThrow {
            ApiException(HttpStatus.NOT_FOUND, "Cluster not found")
        }
        val feedIds = subscriptions.findFeedIdsByUserId(userId)
        val rows = visibleRows(cluster.id, feedIds)
        val titles = feedTitles(rows)
        return StorylineJson(
            cluster = cluster.toJson(),
            totalMembers = cluster.memberCount,
            timeline = keyEntries(rows, titles),
            standsNow = standsNow(rows, cluster.lastSeen),
        )
    }

    private fun visibleRows(clusterId: String, feedIds: List<UUID>): List<TopicClusterMemberRepo.StorylineRow> {
        if (feedIds.isEmpty()) return emptyList()
        return members.findStorylineRows(clusterId, feedIds, PageRequest.of(0, SCAN_MAX))
    }

    private fun feedTitles(rows: List<TopicClusterMemberRepo.StorylineRow>): Map<UUID, String> =
        feeds.findAllById(rows.map { it.feedId }.distinct()).associate { it.id!! to it.title }

    private fun keyEntries(
        rows: List<TopicClusterMemberRepo.StorylineRow>,
        titles: Map<UUID, String>,
    ): List<StorylineEntryJson> {
        val hottestIds = hottestPerDay(rows)
        val seenFeeds = mutableSetOf<UUID>()
        return rows.mapIndexed { index, row ->
            val newSource = seenFeeds.add(row.feedId) && index > 0
            val origin = index == 0
            StorylineEntryJson(
                articleId = row.id,
                title = row.title,
                link = row.link,
                feedId = row.feedId.toString(),
                feedTitle = titles[row.feedId],
                publishedAt = row.publishedAt.toEpochMilli(),
                summary = (row.summary ?: row.excerpt)?.take(SUMMARY_CAP),
                origin = origin,
                newSource = newSource,
                key = origin || newSource || row.id in hottestIds,
            )
        }.filter { it.key }
    }

    private fun hottestPerDay(rows: List<TopicClusterMemberRepo.StorylineRow>): Set<String> {
        val best = mutableMapOf<LocalDate, TopicClusterMemberRepo.StorylineRow>()
        for (row in rows) {
            val day = LocalDate.ofInstant(row.publishedAt, ZoneOffset.UTC)
            val current = best[day]
            if (current == null || row.hot > current.hot) best[day] = row
        }
        return best.values.map { it.id }.toSet()
    }

    private fun standsNow(rows: List<TopicClusterMemberRepo.StorylineRow>, fallbackLatest: Instant): StandsNowJson {
        val latest = rows.lastOrNull()?.publishedAt ?: fallbackLatest
        return StandsNowJson(
            latestAt = latest.toEpochMilli(),
            sourceCount = rows.map { it.feedId }.distinct().size,
            recent = recentPicks(rows).map { row ->
                StorylineRecentJson(row.id, row.title, row.link, row.publishedAt.toEpochMilli())
            },
        )
    }

    private fun recentPicks(
        rows: List<TopicClusterMemberRepo.StorylineRow>,
    ): List<TopicClusterMemberRepo.StorylineRow> {
        if (rows.isEmpty()) return emptyList()
        val windowStart = rows.last().publishedAt.minus(Duration.ofDays(7))
        val inWindow = rows.filter { !it.publishedAt.isBefore(windowStart) }
        val pool = if (inWindow.size >= RECENT_COUNT) inWindow else rows
        return pool.sortedWith(
            compareByDescending<TopicClusterMemberRepo.StorylineRow> { it.hot }.thenByDescending { it.publishedAt },
        ).take(RECENT_COUNT)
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
