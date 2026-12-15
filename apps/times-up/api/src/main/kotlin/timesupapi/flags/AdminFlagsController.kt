package timesupapi.flags

import org.springframework.http.HttpStatus
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RestController
import timesupapi.platform.ApiException
import timesupapi.platform.IdentityUser
import timesupapi.platform.requireAdmin

data class SettingValueBody(val value: String? = null, val confirmToken: String? = null)

/** Q11 admin flags/thresholds: registry list, dry preview, audited apply/revert. */
@RestController
class AdminFlagsController(private val user: IdentityUser, private val service: AdminFlagsService) {
    @GetMapping("/admin/flags", headers = ["X-Api-Version=1"])
    fun list(): List<SettingJson> {
        requireAdmin(user.isAdmin)
        return service.list()
    }

    @PostMapping("/admin/flags/{key}/preview", headers = ["X-Api-Version=1"])
    fun preview(@PathVariable key: String, @RequestBody body: SettingValueBody): SettingPreviewJson {
        requireAdmin(user.isAdmin)
        return service.preview(key, body.value)
    }

    @PostMapping("/admin/flags/{key}/apply", headers = ["X-Api-Version=1"])
    fun apply(@PathVariable key: String, @RequestBody body: SettingValueBody): SettingJson {
        requireAdmin(user.isAdmin)
        val token = body.confirmToken
            ?: throw ApiException(HttpStatus.BAD_REQUEST, "confirmToken is required")
        return service.apply(user.id, key, body.value, token)
    }

    @PostMapping("/admin/flags/{key}/revert", headers = ["X-Api-Version=1"])
    fun revert(@PathVariable key: String): SettingJson {
        requireAdmin(user.isAdmin)
        return service.revert(user.id, key)
    }
}
