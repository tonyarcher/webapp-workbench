package timesupapi.settings
import com.fasterxml.jackson.databind.ObjectMapper
import org.springframework.http.HttpStatus
import org.springframework.transaction.annotation.Transactional
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PutMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RestController
import timesupapi.platform.ApiException
import timesupapi.platform.IdentityUser
import java.time.Instant

@RestController
class SettingsController(
    private val user: IdentityUser,
    private val settings: UserSettingRepo,
    private val mapper: ObjectMapper,
) {
    @GetMapping("/settings", headers = ["X-Api-Version=1"])
    fun list(): SettingsJson = SettingsJson(parseStoredSettings(settings.findByUserId(user.id), mapper))

    @PutMapping("/settings", headers = ["X-Api-Version=1"])
    @Transactional
    fun save(@RequestBody body: SettingsBody): SettingsJson {
        val input = body.settings ?: throw ApiException(HttpStatus.BAD_REQUEST, "settings object is required")
        val validated = validateSettingsInput(input, mapper)
        applyUpserts(validated.upserts)
        applyDeletes(validated.deletes)
        return list()
    }

    private fun applyUpserts(upserts: Map<String, String>) {
        val existing = settings.findByUserId(user.id).associateBy { it.settingKey }
        for ((key, json) in upserts) {
            val row = existing[key]
            if (row == null) {
                settings.save(newRow(key, json))
            } else {
                row.value = json
                row.updatedAt = Instant.now()
                settings.save(row)
            }
        }
    }

    private fun applyDeletes(deletes: Set<String>) {
        for (key in deletes) {
            settings.findByUserIdAndSettingKey(user.id, key)?.let { settings.delete(it) }
        }
    }

    private fun newRow(key: String, json: String): UserSettingEntity = UserSettingEntity(
        userId = user.id,
        settingKey = key,
        value = json,
        updatedAt = Instant.now(),
    )
}
