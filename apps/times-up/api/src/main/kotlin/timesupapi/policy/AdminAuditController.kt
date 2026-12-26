package timesupapi.policy

import jakarta.validation.constraints.Max
import jakarta.validation.constraints.Min
import org.springframework.validation.annotation.Validated
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RequestParam
import org.springframework.web.bind.annotation.RestController
import timesupapi.platform.IdentityUser
import timesupapi.platform.requireAdmin

/** Q10 admin audit timeline/export and access counters. */
@Validated
@RestController
class AdminAuditController(private val user: IdentityUser, private val service: AdminAuditService) {
    @GetMapping("/admin/audit/timeline", headers = ["X-Api-Version=1"])
    fun timeline(
        @RequestParam(required = false) @Min(1) @Max(200) limit: Int?,
        @RequestParam(required = false) actionPrefix: String?,
        @RequestParam(required = false) actor: String?,
        @RequestParam(required = false) dayPart: String?,
    ): AuditTimelineJson {
        requireAdmin(user.isAdmin)
        return service.timeline(user.id, limit, actionPrefix, actor, dayPart)
    }

    @GetMapping("/admin/audit/export", headers = ["X-Api-Version=1"])
    fun export(
        @RequestParam(required = false) format: String?,
        @RequestParam(required = false) actionPrefix: String?,
        @RequestParam(required = false) actor: String?,
        @RequestParam(required = false) dayPart: String?,
    ): AuditExportJson {
        requireAdmin(user.isAdmin)
        return service.export(user.id, format, actionPrefix, actor, dayPart)
    }

    @GetMapping("/admin/access", headers = ["X-Api-Version=1"])
    fun access(): AdminAccessJson {
        requireAdmin(user.isAdmin)
        return service.access()
    }
}
