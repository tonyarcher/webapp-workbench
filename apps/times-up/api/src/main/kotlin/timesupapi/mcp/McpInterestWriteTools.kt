package timesupapi.mcp

import org.springframework.http.HttpStatus
import org.springframework.stereotype.Component
import timesupapi.interests.ApprovalService
import timesupapi.interests.InterestFlagsService
import timesupapi.interests.SourceService
import timesupapi.platform.ApiException
import java.util.UUID

private const val APPROVAL_CONFIRM = "approve"

/** Consented candidate decisions. URL validation and feed creation stay in the source approval service. */
@Component
class McpInterestWriteTools(
    private val sources: SourceService,
    private val approval: ApprovalService,
    private val flags: InterestFlagsService,
) {
    fun approve(userId: UUID, sourceId: UUID, feedUrl: String, title: String): Any {
        requireResolutionEnabled()
        val result = approval.approve(userId, sourceId, feedUrl, title, APPROVAL_CONFIRM)
        return mapOf(
            "ok" to true,
            "status" to "approved",
            "feedId" to result.feedId,
            "created" to result.created,
            "approvalId" to result.approvalId,
            "undoUntil" to result.undoUntil,
        )
    }

    fun skip(userId: UUID, sourceId: UUID, reason: String): Any {
        requireResolutionEnabled()
        if (reason.isBlank()) throw ApiException(HttpStatus.BAD_REQUEST, "reason is required")
        if (sources.get(userId, sourceId) == null) throw ApiException(HttpStatus.NOT_FOUND, "no such source")
        sources.skip(userId, sourceId, reason)
        return mapOf("ok" to true, "status" to "skipped")
    }

    private fun requireResolutionEnabled() {
        if (!flags.flags().resolutionEnabled) throw ApiException(HttpStatus.NOT_FOUND, "source resolution is disabled")
    }
}
