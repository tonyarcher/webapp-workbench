package timesupapi.storage

import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RestController
import timesupapi.platform.IdentityUser
import timesupapi.platform.requireAdmin

/** Operator prune actions (Q3): preview is dry-run only; apply is bounded,
 *  config-gated inside the underlying services, and audit-logged. */
@RestController
class AdminPruneController(private val user: IdentityUser, private val prunes: AdminPruneService) {
    @PostMapping("/admin/storage/prune/bodies/preview", headers = ["X-Api-Version=1"])
    fun previewBodies(): PrunePreviewJson {
        requireAdmin(user.isAdmin)
        return prunes.previewBodies()
    }

    @PostMapping("/admin/storage/prune/bodies/apply", headers = ["X-Api-Version=1"])
    fun applyBodies(): PruneApplyJson {
        requireAdmin(user.isAdmin)
        return prunes.applyBodies(user.id)
    }

    @PostMapping("/admin/storage/prune/offload/preview", headers = ["X-Api-Version=1"])
    fun previewOffload(): PrunePreviewJson {
        requireAdmin(user.isAdmin)
        return prunes.previewOffload()
    }

    @PostMapping("/admin/storage/prune/offload/apply", headers = ["X-Api-Version=1"])
    fun applyOffload(): PruneApplyJson {
        requireAdmin(user.isAdmin)
        return prunes.applyOffload(user.id)
    }

    @PostMapping("/admin/storage/prune/excerpts/preview", headers = ["X-Api-Version=1"])
    fun previewExcerpts(): PrunePreviewJson {
        requireAdmin(user.isAdmin)
        return prunes.previewExcerpts()
    }

    @PostMapping("/admin/storage/prune/excerpts/apply", headers = ["X-Api-Version=1"])
    fun applyExcerpts(): PruneApplyJson {
        requireAdmin(user.isAdmin)
        return prunes.applyExcerpts(user.id)
    }
}
