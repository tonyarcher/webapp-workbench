package timesupapi.settings
import com.fasterxml.jackson.databind.ObjectMapper
import org.springframework.http.HttpStatus
import timesupapi.platform.ApiException

/**
 * Validation for the account-owned UI settings synced across a reader's
 * devices (Feedly-style: web and mobile read and write the same keys).
 * Values are stored as canonical JSON text; an explicit null deletes the key.
 */
val ALLOWED_SETTING_KEYS: Set<String> = setOf(
    "interesting-shadow",
    "interesting-order",
    "interesting-strictness",
    "interesting-unread-only",
    "view-settings",
    "default-view-settings",
    "sidebar-sections",
    "views-order",
    "feed-sort",
    "today-settings",
    "hide-read-by-folder",
    "ignored-folders",
    "quiet-hours",
    "reading-depth",
    "notifications-enabled",
    "briefing-schedule",
    "beats",
)

const val MAX_SETTING_VALUE_CHARS: Int = 16384

data class ValidatedSettings(val upserts: Map<String, String>, val deletes: Set<String>)

/** Split a PUT body into canonical JSON upserts and explicit-null deletes. */
fun validateSettingsInput(input: Map<String, Any?>, mapper: ObjectMapper): ValidatedSettings {
    val upserts = mutableMapOf<String, String>()
    val deletes = mutableSetOf<String>()
    for ((key, value) in input) {
        if (key !in ALLOWED_SETTING_KEYS) throw ApiException(HttpStatus.BAD_REQUEST, "unknown setting: $key")
        if (value == null) {
            deletes.add(key)
            continue
        }
        upserts[key] = canonicalValue(key, value, mapper)
    }
    return ValidatedSettings(upserts, deletes)
}

private fun canonicalValue(key: String, value: Any, mapper: ObjectMapper): String {
    val json = mapper.writeValueAsString(value)
    if (json.length > MAX_SETTING_VALUE_CHARS) throw ApiException(HttpStatus.BAD_REQUEST, "setting too large: $key")
    return json
}

/** Stored rows back to objects; a corrupt row is skipped, never a 500. */
fun parseStoredSettings(rows: List<UserSettingEntity>, mapper: ObjectMapper): Map<String, Any> {
    val out = mutableMapOf<String, Any>()
    for (row in rows) {
        try {
            mapper.readValue(row.value, Any::class.java)?.let { out[row.settingKey] = it }
        } catch (_: Exception) {
            continue
        }
    }
    return out
}
