package timesupapi.feeds

import jakarta.validation.constraints.Max
import jakarta.validation.constraints.Min
import org.springframework.http.HttpStatus
import org.springframework.validation.annotation.Validated
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestParam
import org.springframework.web.bind.annotation.RestController
import timesupapi.platform.ApiException
import timesupapi.platform.IdentityUser
import timesupapi.platform.isUuid
import timesupapi.platform.requireAdmin
import java.util.UUID

private const val DEFAULT_LIST_LIMIT = 50
private const val MOVED_LIMIT = 100

data class FeedOpsPageJson(val feeds: List<FeedOpsJson>)

data class BulkRemovePreviewBody(val ids: List<String>? = null)

data class BulkRemoveApplyBody(val ids: List<String>? = null, val confirmToken: String? = null)

/** Q5 operator feed-pool surface: ops rows, pause/refetch, moved URLs, bulk removal. */
@Validated
@RestController
class AdminFeedOpsController(private val user: IdentityUser, private val service: AdminFeedOpsService) {
    @GetMapping("/admin/feeds/ops", headers = ["X-Api-Version=1"])
    fun listOps(@RequestParam(required = false) ids: String?): FeedOpsPageJson {
        requireAdmin(user.isAdmin)
        val parsed = parseIds(ids)
        return FeedOpsPageJson(
            if (parsed.isEmpty()) service.summary(DEFAULT_LIST_LIMIT).stalest else service.listOps(parsed),
        )
    }

    @GetMapping("/admin/feeds/ops/summary", headers = ["X-Api-Version=1"])
    fun summary(@RequestParam(required = false) @Min(1) @Max(100) limit: Int?): FeedOpsSummaryJson {
        requireAdmin(user.isAdmin)
        return service.summary(limit ?: DEFAULT_LIST_LIMIT)
    }

    @PostMapping("/admin/feeds/{id}/pause", headers = ["X-Api-Version=1"])
    fun pause(@PathVariable id: String) {
        requireAdmin(user.isAdmin)
        service.setPaused(user.id, parseId(id), true)
    }

    @PostMapping("/admin/feeds/{id}/resume", headers = ["X-Api-Version=1"])
    fun resume(@PathVariable id: String) {
        requireAdmin(user.isAdmin)
        service.setPaused(user.id, parseId(id), false)
    }

    @PostMapping("/admin/feeds/{id}/refetch", headers = ["X-Api-Version=1"])
    fun refetch(@PathVariable id: String) {
        requireAdmin(user.isAdmin)
        service.refetch(user.id, parseId(id))
    }

    @GetMapping("/admin/feeds/moved", headers = ["X-Api-Version=1"])
    fun moved(): FeedOpsPageJson {
        requireAdmin(user.isAdmin)
        return FeedOpsPageJson(service.movedList(MOVED_LIMIT))
    }

    @PostMapping("/admin/feeds/{id}/moved/accept", headers = ["X-Api-Version=1"])
    fun acceptMoved(@PathVariable id: String) {
        requireAdmin(user.isAdmin)
        service.acceptMoved(user.id, parseId(id))
    }

    @PostMapping("/admin/feeds/{id}/moved/skip", headers = ["X-Api-Version=1"])
    fun skipMoved(@PathVariable id: String) {
        requireAdmin(user.isAdmin)
        service.skipMoved(user.id, parseId(id))
    }

    @PostMapping("/admin/feeds/bulk-remove/preview", headers = ["X-Api-Version=1"])
    fun previewBulkRemove(@RequestBody body: BulkRemovePreviewBody): BulkRemovePreviewJson {
        requireAdmin(user.isAdmin)
        return service.previewBulkRemove(parseBodyIds(body.ids))
    }

    @PostMapping("/admin/feeds/bulk-remove/apply", headers = ["X-Api-Version=1"])
    fun applyBulkRemove(@RequestBody body: BulkRemoveApplyBody) {
        requireAdmin(user.isAdmin)
        val token = body.confirmToken ?: throw ApiException(HttpStatus.BAD_REQUEST, "confirmToken is required")
        service.applyBulkRemove(user.id, parseBodyIds(body.ids), token)
    }
}

private fun parseId(id: String): UUID {
    if (!isUuid(id)) throw ApiException(HttpStatus.BAD_REQUEST, "invalid feed id")
    return UUID.fromString(id)
}

private fun parseIds(ids: String?): List<UUID> {
    if (ids.isNullOrBlank()) return emptyList()
    return ids.split(',').map { it.trim() }.filter { it.isNotEmpty() }.map { parseId(it) }
}

private fun parseBodyIds(ids: List<String>?): List<UUID> {
    val raw = ids ?: throw ApiException(HttpStatus.BAD_REQUEST, "ids array is required")
    return raw.map { parseId(it) }.distinct()
}
