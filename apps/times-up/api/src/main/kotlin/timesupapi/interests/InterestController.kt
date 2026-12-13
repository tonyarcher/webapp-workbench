package timesupapi.interests

import org.springframework.http.HttpStatus
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RestController
import timesupapi.platform.ApiException
import timesupapi.platform.IdentityUser
import timesupapi.silo.SiloInterestPublisher
import timesupapi.silo.publishInterestQuietly
import java.util.UUID

data class InterestJson(
    val id: String,
    val kind: String,
    val label: String,
    val key: String,
    val weight: Double,
    val origin: String,
    val enabled: Boolean,
)

data class ImportRequest(val topics: String? = null, val sources: String? = null)
data class ImportResponse(
    val fingerprint: String,
    val topics: ImportReport,
    val sources: ImportReport,
    val applied: Boolean = false,
    val batchId: UUID? = null,
)

data class LaneJson(
    val articleId: String,
    val title: String,
    val score: Double,
    val reason: String,
    val sourceLabel: String? = null,
    val interestKey: String? = null,
    val interestLabel: String? = null,
)
data class LaneResponse(val builtAt: Long, val rows: List<LaneJson>)

data class FeedbackRequest(val interestKey: String, val action: String)
data class FeedbackResponse(val interestKey: String, val newWeight: Double)

data class EditInterestRequest(
    val id: String,
    val label: String? = null,
    val weight: Double? = null,
    val enabled: Boolean? = null,
    val kind: String? = null,
)
data class AddInterestRequest(val kind: String, val label: String)
data class ForgetInterestRequest(val id: String, val reason: String = "")
data class MergeInterestRequest(val id: String, val targetId: String)

private fun ImportResult.toResponse(): ImportResponse = ImportResponse(fingerprint, topics, sources, applied, batchId)

@RestController
class InterestController(
    private val user: IdentityUser,
    private val service: InterestService,
    private val lane: PromotionLaneService,
    private val feedback: InterestFeedbackService,
    private val editor: InterestEditorService,
    private val flags: InterestFlagsService,
    private val siloPublisher: SiloInterestPublisher? = null,
) {
    @GetMapping("/interests", headers = ["X-Api-Version=1"])
    fun list(): List<InterestJson> = service.list(user.id).map { it.toJson() }

    @PostMapping("/interests/import/preview", headers = ["X-Api-Version=1"])
    fun preview(@RequestBody body: ImportRequest): ImportResponse {
        requireImportEnabled(flags)
        return service.preview(body.topics ?: "", body.sources ?: "").toResponse()
    }

    @PostMapping("/interests/import", headers = ["X-Api-Version=1"])
    fun import(@RequestBody body: ImportRequest): ImportResponse {
        requireImportEnabled(flags)
        return service.import(user.id, body.topics ?: "", body.sources ?: "").toResponse()
    }

    @GetMapping("/interests/lane", headers = ["X-Api-Version=1"])
    fun lane(): LaneResponse {
        val r = lane.build(user.id)
        return LaneResponse(
            r.builtAt,
            r.rows.map {
                LaneJson(it.articleId, it.title, it.score, it.reason, it.sourceLabel, it.interestKey, it.interestLabel)
            },
        )
    }

    @PostMapping("/interests/feedback", headers = ["X-Api-Version=1"])
    fun feedback(@RequestBody body: FeedbackRequest): FeedbackResponse {
        val response = FeedbackResponse(body.interestKey, feedback.feedback(user.id, body.interestKey, body.action))
        if (response.newWeight != 0.0) publishQuietly()
        return response
    }

    @PostMapping("/interests/edit", headers = ["X-Api-Version=1"])
    fun edit(@RequestBody body: EditInterestRequest): Map<String, Boolean> {
        val changed = body.hasChanges()
        val ok = editInterest(editor, user.id, body)
        if (changed) publishQuietly()
        return mapOf("ok" to ok)
    }

    @PostMapping("/interests/add", headers = ["X-Api-Version=1"])
    fun add(@RequestBody body: AddInterestRequest): Map<String, String?> {
        val row = editor.addManual(user.id, body.kind, body.label)
        if (row != null) publishQuietly()
        return mapOf("id" to row?.id?.toString())
    }

    @PostMapping("/interests/forget", headers = ["X-Api-Version=1"])
    fun forget(@RequestBody body: ForgetInterestRequest): Map<String, Boolean> {
        val ok = editor.forget(user.id, UUID.fromString(body.id), body.reason)
        if (ok) publishQuietly()
        return mapOf("ok" to ok)
    }

    @PostMapping("/interests/merge", headers = ["X-Api-Version=1"])
    fun merge(@RequestBody body: MergeInterestRequest): Map<String, Boolean> {
        val ok = editor.merge(user.id, UUID.fromString(body.id), UUID.fromString(body.targetId))
        if (ok) publishQuietly()
        return mapOf("ok" to ok)
    }

    private fun publishQuietly() {
        lane.invalidate(user.id)
        siloPublisher?.let { publishInterestQuietly(it, user.id) }
    }
}

private fun editInterest(editor: InterestEditorService, userId: UUID, body: EditInterestRequest): Boolean {
    val id = UUID.fromString(body.id)
    var ok = true
    body.label?.let { if (!editor.rename(userId, id, it)) ok = false }
    body.weight?.let { if (!editor.setWeight(userId, id, it)) ok = false }
    body.enabled?.let { if (!editor.setEnabled(userId, id, it)) ok = false }
    body.kind?.let { if (!editor.changeKind(userId, id, it)) ok = false }
    return ok
}

private fun EditInterestRequest.hasChanges(): Boolean =
    label != null || weight != null || enabled != null || kind != null

private fun InterestEntity.toJson(): InterestJson =
    InterestJson(id.toString(), kind, label, key, weight, origin, enabled)

private fun requireImportEnabled(flags: InterestFlagsService) {
    if (!flags.flags().importEnabled) throw ApiException(HttpStatus.NOT_FOUND, "interest import is disabled")
}
