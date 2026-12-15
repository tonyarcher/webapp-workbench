package timesupapi.searchops

import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RestController
import timesupapi.platform.IdentityUser
import timesupapi.platform.requireAdmin

/** Q8 admin search status: sizes, search counters, trigger readings. Read-only. */
@RestController
class AdminSearchOpsController(private val user: IdentityUser, private val service: AdminSearchOpsService) {
    @GetMapping("/admin/search/ops", headers = ["X-Api-Version=1"])
    fun ops(): AdminSearchOpsJson {
        requireAdmin(user.isAdmin)
        return service.ops()
    }
}
