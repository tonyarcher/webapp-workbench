package siloapi.interests

import org.springframework.data.domain.PageRequest
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional

private const val AGGREGATED_INTEREST_LIMIT = 100
private const val AGGREGATED_REF_LIMIT = 50

/**
 * All-readers aggregation over the hard interest graph: enabled interest
 * keys ranked by distinct-reader count (label is the greatest label for
 * the key), and Times Up source refs ranked by summed score, with the
 * best-scoring row supplying metadata. Queries are grouped and bounded
 * by LIMIT; only the top ref ids' rows are then loaded. Anonymous
 * clients apply the same bounded rules as the signed-in per-user
 * context (#598); no private rows leak, since only aggregate counts and
 * shared lane refs leave the service. Unscored refs keep a null total.
 */
@Service
class AggregatedInterestsService(private val nodes: InterestNodeRepo, private val refs: SourceRefRepo) {
    @Transactional(readOnly = true)
    fun aggregated(): AggregatedInterestContext = AggregatedInterestContext(
        interests = aggregateInterests(),
        mutedKeys = emptyList(),
        sourceRefs = aggregateRefs(),
    )

    private fun aggregateInterests(): List<InterestNode> =
        nodes.findAggregatedInterests(PageRequest.of(0, AGGREGATED_INTEREST_LIMIT))
            .map { row ->
                InterestNode(
                    kind = row.kind,
                    key = row.key,
                    label = row.label,
                    weight = row.readers.toDouble(),
                    origin = "aggregated",
                    enabled = true,
                )
            }

    private fun aggregateRefs(): List<SourceRef> {
        val scored = refs.findAggregatedRefScores(PageRequest.of(0, AGGREGATED_REF_LIMIT))
        if (scored.isEmpty()) return emptyList()
        val byId = refs.findBySourceIdIn(scored.map { it.sourceId }.toSet())
            .groupBy { it.sourceKind to it.sourceId }
        return scored.mapNotNull { row ->
            val best = byId[row.sourceKind to row.sourceId]?.maxByOrNull { it.score ?: 0.0 }
                ?: return@mapNotNull null
            SourceRef(
                sourceKind = row.sourceKind,
                sourceId = row.sourceId,
                url = best.url,
                title = best.title,
                publishedAt = best.publishedAt,
                score = row.total,
                reason = best.reason,
                interestKey = best.interestKey,
            )
        }
    }
}
