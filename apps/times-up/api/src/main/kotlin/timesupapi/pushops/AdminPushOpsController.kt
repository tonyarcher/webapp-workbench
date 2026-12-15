package timesupapi.pushops

import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RestController
import timesupapi.platform.IdentityUser
import timesupapi.platform.requireAdmin

/** Q9 admin notification operations: delivery state plus operator test send. */
@RestController
class AdminPushOpsController(private val user: IdentityUser, private val service: AdminPushOpsService) {
    @GetMapping("/admin/push/ops", headers = ["X-Api-Version=1"])
    fun ops(): AdminPushOpsJson {
        requireAdmin(user.isAdmin)
        return service.ops(user.id)
    }

    @PostMapping("/admin/push/test-send", headers = ["X-Api-Version=1"])
    fun testSend(): PushTestSendJson {
        requireAdmin(user.isAdmin)
        return service.testSend(user.id)
    }
}
