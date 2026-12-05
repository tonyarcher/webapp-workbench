package timesupapi.push
import com.fasterxml.jackson.core.JsonProcessingException
import com.fasterxml.jackson.databind.ObjectMapper
import timesupapi.platform.log.log
import java.time.Instant
import java.time.ZoneId
import java.time.ZonedDateTime

internal const val QUIET_DEFAULT_START = 22 * 60
internal const val QUIET_DEFAULT_END = 7 * 60
internal const val MINUTES_PER_DAY = 24 * 60

data class QuietWindow(
    val enabled: Boolean = false,
    val startMinute: Int = QUIET_DEFAULT_START,
    val endMinute: Int = QUIET_DEFAULT_END,
    val zoneId: String? = null,
)

/**
 * Server mirror of the client's quiet-hours window. Minutes are wall-clock in
 * the reader's IANA zone (synced with the setting); without a valid zone the
 * server cannot tell local time, so it does not suppress — the client-side
 * gates still apply while a tab is open.
 */
object QuietHoursPolicy {
    fun isQuiet(now: Instant, window: QuietWindow): Boolean {
        if (!window.enabled || window.startMinute == window.endMinute) return false
        val zone = window.zoneId?.let { runCatching { ZoneId.of(it) }.getOrNull() } ?: return false
        val local = ZonedDateTime.ofInstant(now, zone)
        val minute = local.hour * 60 + local.minute
        return if (window.startMinute < window.endMinute) {
            minute >= window.startMinute && minute < window.endMinute
        } else {
            minute >= window.startMinute || minute < window.endMinute
        }
    }

    fun parse(rawJson: String?, mapper: ObjectMapper): QuietWindow {
        if (rawJson.isNullOrBlank()) return QuietWindow()
        return try {
            val node = mapper.readTree(rawJson)
            QuietWindow(
                enabled = node.path("enabled").asBoolean(false),
                startMinute = validMinute(node.path("startMinute"), QUIET_DEFAULT_START),
                endMinute = validMinute(node.path("endMinute"), QUIET_DEFAULT_END),
                zoneId = node.path("timeZone").asText(null)?.ifBlank { null },
            )
        } catch (err: JsonProcessingException) {
            log(
                "times-up-api",
                "warn",
                "quiet-hours setting unreadable; treating as disabled",
                mapOf("err" to err.javaClass.simpleName),
            )
            QuietWindow()
        }
    }

    private fun validMinute(node: com.fasterxml.jackson.databind.JsonNode, fallback: Int): Int {
        val value = node.asInt(-1)
        return if (node.isNumber && value in 0 until MINUTES_PER_DAY) value else fallback
    }
}
