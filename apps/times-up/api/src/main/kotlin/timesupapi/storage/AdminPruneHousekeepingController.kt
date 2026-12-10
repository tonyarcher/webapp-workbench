package timesupapi.storage

import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RestController
import timesupapi.platform.IdentityUser
import timesupapi.platform.requireAdmin

/** Operator prune actions (Q3): preview is dry-run only; apply is bounded,
 *  config-gated inside the underlying services, and audit-logged. */
@RestController
class AdminPruneHousekeepingController(
    private val user: IdentityUser,
    private val prunes: AdminPruneHousekeepingService,
) {
    @PostMapping("/admin/storage/prune/usage/preview", headers = ["X-Api-Version=1"])
    fun previewUsage(): PrunePreviewJson {
        requireAdmin(user.isAdmin)
        return prunes.previewUsage()
    }

    @PostMapping("/admin/storage/prune/usage/apply", headers = ["X-Api-Version=1"])
    fun applyUsage(): PruneApplyJson {
        requireAdmin(user.isAdmin)
        return prunes.applyUsage(user.id)
    }

    @PostMapping("/admin/storage/prune/retention/preview", headers = ["X-Api-Version=1"])
    fun previewRetention(): PrunePreviewJson {
        requireAdmin(user.isAdmin)
        return prunes.previewRetention()
    }

    @PostMapping("/admin/storage/prune/retention/apply", headers = ["X-Api-Version=1"])
    fun applyRetention(): PruneApplyJson {
        requireAdmin(user.isAdmin)
        return prunes.applyRetention(user.id)
    }

    @PostMapping("/admin/storage/prune/orphans/preview", headers = ["X-Api-Version=1"])
    fun previewOrphans(): PrunePreviewJson {
        requireAdmin(user.isAdmin)
        return prunes.previewOrphans()
    }

    @PostMapping("/admin/storage/prune/orphans/apply", headers = ["X-Api-Version=1"])
    fun applyOrphans(): PruneApplyJson {
        requireAdmin(user.isAdmin)
        return prunes.applyOrphans(user.id)
    }
}
