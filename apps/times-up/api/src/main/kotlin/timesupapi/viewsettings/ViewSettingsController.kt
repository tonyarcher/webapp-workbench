package timesupapi.viewsettings

import org.springframework.http.HttpStatus
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PutMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RestController
import timesupapi.platform.ApiException
import timesupapi.platform.IdentityUser

/** Per-view settings documents, versioned like the other data routes. */
@RestController
class ViewSettingsController(private val user: IdentityUser, private val service: ViewSettingsService) {
    @GetMapping("/view-settings", headers = ["X-Api-Version=1"])
    fun list(): ViewSettingsJson = ViewSettingsJson(service.load(user.id))

    @PutMapping("/view-settings", headers = ["X-Api-Version=1"])
    fun save(@RequestBody body: ViewSettingsBody): ViewSettingsJson {
        val patch = body.settings ?: throw ApiException(HttpStatus.BAD_REQUEST, "settings object is required")
        return ViewSettingsJson(service.save(user.id, patch))
    }
}
