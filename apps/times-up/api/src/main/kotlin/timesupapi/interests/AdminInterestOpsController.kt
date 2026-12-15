package timesupapi.interests

import org.springframework.http.HttpStatus
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RestController
import timesupapi.platform.ApiException
import timesupapi.platform.IdentityUser
import timesupapi.platform.isUuid
import timesupapi.platform.requireAdmin
import java.util.UUID

data class InterestCancelBody(val confirmToken: String? = null)

/** Q7 admin interest ops: batches, resolver queue, promotion lane, budgets. */
@RestController
class AdminInterestOpsController(private val user: IdentityUser, private val service: AdminInterestOpsService) {
    @GetMapping("/admin/interests/ops", headers = ["X-Api-Version=1"])
    fun ops(): AdminInterestOpsJson {
        requireAdmin(user.isAdmin)
        return service.ops(user.id)
    }

    @PostMapping("/admin/interests/import/{batchId}/pause", headers = ["X-Api-Version=1"])
    fun pauseBatch(@PathVariable batchId: String) {
        requireAdmin(user.isAdmin)
        service.setBatchPaused(user.id, parseId(batchId), true)
    }

    @PostMapping("/admin/interests/import/{batchId}/resume", headers = ["X-Api-Version=1"])
    fun resumeBatch(@PathVariable batchId: String) {
        requireAdmin(user.isAdmin)
        service.setBatchPaused(user.id, parseId(batchId), false)
    }

    @PostMapping("/admin/interests/import/{batchId}/cancel/preview", headers = ["X-Api-Version=1"])
    fun previewCancel(@PathVariable batchId: String): ImportCancelPreviewJson {
        requireAdmin(user.isAdmin)
        return service.previewCancel(user.id, parseId(batchId))
    }

    @PostMapping("/admin/interests/import/{batchId}/cancel", headers = ["X-Api-Version=1"])
    fun applyCancel(@PathVariable batchId: String, @RequestBody body: InterestCancelBody) {
        requireAdmin(user.isAdmin)
        val token = body.confirmToken ?: throw ApiException(HttpStatus.BAD_REQUEST, "confirmToken is required")
        service.applyCancel(user.id, parseId(batchId), token)
    }

    @PostMapping("/admin/interests/resolver/pause", headers = ["X-Api-Version=1"])
    fun pauseResolver() {
        requireAdmin(user.isAdmin)
        service.setResolverPaused(user.id, true)
    }

    @PostMapping("/admin/interests/resolver/resume", headers = ["X-Api-Version=1"])
    fun resumeResolver() {
        requireAdmin(user.isAdmin)
        service.setResolverPaused(user.id, false)
    }

    @PostMapping("/admin/interests/promotion/rebuild", headers = ["X-Api-Version=1"])
    fun rebuildPromotion(): PromotionOpsJson {
        requireAdmin(user.isAdmin)
        return service.rebuildPromotion(user.id)
    }
}

private fun parseId(id: String): UUID {
    if (!isUuid(id)) throw ApiException(HttpStatus.BAD_REQUEST, "invalid batch id")
    return UUID.fromString(id)
}
