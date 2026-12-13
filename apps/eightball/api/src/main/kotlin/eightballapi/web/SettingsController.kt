package eightballapi.web

import eightballapi.persist.UserSettingsEntity
import eightballapi.persist.UserSettingsRepo
import org.springframework.dao.DataIntegrityViolationException
import org.springframework.http.HttpStatus
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PutMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RestController
import tools.jackson.databind.JsonNode
import tools.jackson.databind.json.JsonMapper
import java.time.Instant

data class SettingsBody(val settings: JsonNode?, val updatedAt: Instant?)

data class SettingsPutBody(val settings: JsonNode)

/**
 * Per-user synced settings document (S7 companion v1). The client owns the
 * shape; the server stores the JSON verbatim per user and returns it whole.
 * Absence is a 200 with nulls, not a 404: a fresh account simply has nothing
 * synced yet, and the client keeps its local settings in that case.
 */
@RestController
@RequestMapping("/api/v1", headers = ["X-Api-Version=1"])
class SettingsController(private val identity: IdentityUser, private val settings: UserSettingsRepo) {
    private val mapper = JsonMapper.builder().findAndAddModules().build()

    @GetMapping("/settings")
    fun getSettings(): SettingsBody {
        val existing = settings.findByUserId(identity.id)
        return if (existing == null) {
            SettingsBody(null, null)
        } else {
            SettingsBody(mapper.readTree(existing.settingsJson), existing.updatedAt)
        }
    }

    @PutMapping("/settings")
    fun putSettings(@RequestBody body: SettingsPutBody): SettingsBody {
        if (!body.settings.isObject) {
            throw ApiException(HttpStatus.BAD_REQUEST, "settings must be a JSON object")
        }
        val saved = saveSettings(body.settings.toString())
        return SettingsBody(mapper.readTree(saved.settingsJson), saved.updatedAt)
    }

    private fun saveSettings(json: String): UserSettingsEntity {
        val existing = settings.findByUserId(identity.id)
        if (existing != null) {
            existing.settingsJson = json
            existing.updatedAt = Instant.now()
            return settings.save(existing)
        }
        return try {
            settings.save(
                UserSettingsEntity(
                    userId = identity.id,
                    settingsJson = json,
                    updatedAt = Instant.now(),
                ),
            )
        } catch (_: DataIntegrityViolationException) {
            // A parallel first write created the row; update it instead.
            val raced = settings.findByUserId(identity.id)
                ?: throw ApiException(HttpStatus.INTERNAL_SERVER_ERROR, "internal error")
            raced.settingsJson = json
            raced.updatedAt = Instant.now()
            settings.save(raced)
        }
    }
}
