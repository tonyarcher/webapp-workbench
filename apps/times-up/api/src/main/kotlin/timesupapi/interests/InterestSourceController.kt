package timesupapi.interests

import org.springframework.http.HttpStatus
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RestController
import timesupapi.platform.ApiException
import timesupapi.platform.IdentityUser
import java.util.UUID

data class InterestSourceJson(
    val id: String,
    val label: String,
    val key: String,
    val host: String?,
    val feedId: String?,
    val resolved: Boolean,
    val validated: Boolean,
    val confidence: Double,
    val skippedAt: Long? = null,
    val skipReason: String? = null,
)

data class CandidateFeedJson(
    val url: String,
    val title: String,
    val type: String,
    val confidence: Float,
    val recentTitles: List<String>,
    val lastPublished: Long?,
)

data class SourceCandidateResponse(val label: String, val host: String?, val feeds: List<CandidateFeedJson>)

data class SourceFeedRequest(val feedUrl: String, val title: String)
data class SourceApprovalRequest(val feedUrl: String, val title: String, val confirm: String)

/** Source profile list, read-only feed discovery, and explicit feed approval. */
@RestController
class InterestSourceController(
    private val user: IdentityUser,
    private val service: InterestService,
    private val sources: SourceService,
    private val candidates: CandidateService,
    private val approval: ApprovalService,
    private val picks: SourcePickService,
    private val wirePicks: WirePickService,
    private val flags: InterestFlagsService,
) {
    @GetMapping("/interests/sources", headers = ["X-Api-Version=1"])
    fun list(): List<InterestSourceJson> = service.sources(user.id).map {
        InterestSourceJson(
            it.id.toString(),
            it.label,
            it.key,
            it.host,
            it.feedId?.toString(),
            it.resolved,
            it.validated,
            it.confidence,
            it.skippedAt?.toEpochMilli(),
            it.skipReason,
        )
    }

    @GetMapping("/interests/source-picks", headers = ["X-Api-Version=1"])
    fun sourcePicks(): List<SourcePick> = picks.picks(user.id)

    @GetMapping("/interests/wire-picks", headers = ["X-Api-Version=1"])
    fun wirePicks(): List<WirePick> = wirePicks.picks(user.id)

    @PostMapping("/interests/sources/{id}/candidates", headers = ["X-Api-Version=1"])
    fun candidates(@PathVariable id: UUID): SourceCandidateResponse {
        requireResolutionEnabled()
        val source = sources.get(user.id, id) ?: throw ApiException(HttpStatus.NOT_FOUND, "no such source")
        if (!source.resolved || source.host == null) throw ApiException(HttpStatus.CONFLICT, "source is not resolved")
        val result = candidates.forSource(source)
        if (result.feeds.isNotEmpty()) {
            sources.markValidated(user.id, id, result.feeds.maxOf { it.confidence.toDouble() })
        }
        return SourceCandidateResponse(
            result.label,
            result.host,
            result.feeds.map {
                CandidateFeedJson(it.url, it.title, it.type, it.confidence, it.recentTitles, it.lastPublished)
            },
        )
    }

    @PostMapping("/interests/sources/{id}/approval-preview", headers = ["X-Api-Version=1"])
    fun preview(@PathVariable id: UUID, @RequestBody body: SourceFeedRequest): SourceApprovalPreview {
        requireResolutionEnabled()
        return approval.preview(user.id, id, body.feedUrl, body.title)
    }

    @PostMapping("/interests/sources/{id}/approve", headers = ["X-Api-Version=1"])
    fun approve(@PathVariable id: UUID, @RequestBody body: SourceApprovalRequest): SourceApprovalResult {
        requireResolutionEnabled()
        return approval.approve(user.id, id, body.feedUrl, body.title, body.confirm)
    }

    @PostMapping("/interests/sources/approvals/{approvalId}/undo", headers = ["X-Api-Version=1"])
    fun undo(@PathVariable approvalId: UUID): Map<String, Boolean> {
        requireResolutionEnabled()
        return mapOf("undone" to approval.undo(user.id, approvalId))
    }

    private fun requireResolutionEnabled() {
        if (!flags.flags().resolutionEnabled) throw ApiException(HttpStatus.NOT_FOUND, "source resolution is disabled")
    }
}
