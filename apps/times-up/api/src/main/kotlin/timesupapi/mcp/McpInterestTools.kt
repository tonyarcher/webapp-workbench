package timesupapi.mcp

import org.springframework.stereotype.Component
import timesupapi.interests.ImportBatchEntity
import timesupapi.interests.ImportBatchService
import timesupapi.interests.InterestEntity
import timesupapi.interests.InterestService
import timesupapi.interests.LaneRow
import timesupapi.interests.PromotionLaneService
import timesupapi.interests.SourceEntity
import timesupapi.interests.SourceService
import java.util.UUID

@Component
class McpInterestTools(
    private val interests: InterestService,
    private val sources: SourceService,
    private val lane: PromotionLaneService,
    private val batches: ImportBatchService,
) {
    fun interests(userId: UUID): Any {
        val sourceByKey = sources.list(userId).associateBy { it.key }
        return mapOf(
            "interests" to interests.list(userId).map { interestJson(it, sourceByKey) },
        )
    }

    fun promotions(userId: UUID): Any {
        val result = lane.build(userId)
        return mapOf(
            "builtAt" to result.builtAt,
            "count" to result.rows.size,
            "emptyReason" to result.emptyReason,
            "rows" to result.rows.map {
                mapOf(
                    "articleId" to it.articleId,
                    "score" to it.score,
                    "reason" to it.reason,
                    "sourceLabel" to it.sourceLabel,
                    "interestKey" to it.interestKey,
                    "interestLabel" to it.interestLabel,
                )
            },
        )
    }

    fun explainPromotion(userId: UUID, articleId: String): Any {
        val row = lane.build(userId).rows.firstOrNull { it.articleId == articleId }
        return mapOf(
            "articleId" to articleId,
            "promoted" to (row != null),
            "score" to row?.score,
            "reason" to row?.reason,
            "sourceLabel" to row?.sourceLabel,
            "interestKey" to row?.interestKey,
            "interestLabel" to row?.interestLabel,
            "reasons" to reasons(row),
        )
    }

    fun importStatus(userId: UUID): Any = mapOf(
        "batches" to batches.status(userId).map { it.toJson() },
    )
}

private fun interestJson(interest: InterestEntity, sources: Map<String, SourceEntity>): Map<String, Any?> {
    val source = sources[interest.key].takeIf { interest.kind == "SOURCE" }
    return mapOf(
        "kind" to interest.kind,
        "label" to interest.label,
        "key" to interest.key,
        "weight" to interest.weight,
        "origin" to interest.origin,
        "enabled" to interest.enabled,
        "source" to source?.let {
            mapOf(
                "host" to it.host,
                "feedId" to it.feedId?.toString(),
                "resolved" to it.resolved,
                "validated" to it.validated,
                "skippedAt" to it.skippedAt?.toEpochMilli(),
                "skipReason" to it.skipReason,
            )
        },
    )
}

private fun reasons(row: LaneRow?): List<Map<String, Any?>> = buildList {
    if (row == null) return@buildList
    row.sourceLabel?.let { add(mapOf("type" to "followed_source", "label" to it)) }
    if (row.interestLabel != null) {
        add(mapOf("type" to "matched_interest", "key" to row.interestKey, "label" to row.interestLabel))
    } else if (row.reason == "matched interest") {
        add(mapOf("type" to "matched_interest", "key" to null, "label" to null))
    }
}

private fun ImportBatchEntity.toJson(): Map<String, Any?> = mapOf(
    "id" to id.toString(),
    "state" to state,
    "parsed" to parsed,
    "resolved" to resolved,
    "discovered" to discovered,
    "failed" to failed,
    "pending" to pending,
    "createdAt" to createdAt.toEpochMilli(),
    "updatedAt" to updatedAt.toEpochMilli(),
)
