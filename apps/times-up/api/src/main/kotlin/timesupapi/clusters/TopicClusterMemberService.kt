package timesupapi.clusters

import org.springframework.data.domain.PageRequest
import org.springframework.http.HttpStatus
import org.springframework.stereotype.Service
import timesupapi.feeds.SubscriptionRepo
import timesupapi.platform.ApiException
import java.util.UUID

/** Subscriber-owned member rows for one learned topic cluster. */
@Service
class TopicClusterMemberService(
    private val clusters: TopicClusterRepo,
    private val members: TopicClusterMemberRepo,
    private val subscriptions: SubscriptionRepo,
    private val aliases: TopicClusterAliasRepo,
) {
    fun members(clusterId: String, userId: UUID, limit: Int): List<TopicClusterMemberRepo.MemberRow> {
        val resolved = resolve(clusterId)
        if (!clusters.existsById(resolved)) throw ApiException(HttpStatus.NOT_FOUND, "Cluster not found")
        val feedIds = subscriptions.findFeedIdsByUserId(userId)
        if (feedIds.isEmpty()) return emptyList()
        val page = PageRequest.of(0, limit.coerceIn(1, MAX_MEMBERS))
        return members.findMemberRows(resolved, feedIds, page)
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

    private companion object {
        const val MAX_MEMBERS = 50
        const val MAX_ALIAS_HOPS = 10
    }
}
