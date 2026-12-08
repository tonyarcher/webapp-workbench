package timesupapi.push

import com.fasterxml.jackson.databind.ObjectMapper
import java.time.DayOfWeek
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.ZoneOffset

const val BRIEFING_MORNING_MINUTE: Int = 7 * 60
const val BRIEFING_EVENING_MINUTE: Int = 19 * 60
private const val SLOT_WINDOW_HOURS: Long = 2

data class BriefingSchedule(
    val enabled: Boolean = false,
    val morningMinute: Int = BRIEFING_MORNING_MINUTE,
    val eveningMinute: Int = BRIEFING_EVENING_MINUTE,
    val zone: ZoneId = ZoneOffset.UTC,
)

data class DueBriefing(val date: LocalDate, val kind: String, val weekend: Boolean)

/** Server mirror of the client's `briefing-schedule` synced setting. */
object BriefingSchedules {
    fun parse(rawJson: String?, mapper: ObjectMapper): BriefingSchedule {
        if (rawJson.isNullOrBlank()) return BriefingSchedule()
        val node = runCatching { mapper.readTree(rawJson) }.getOrNull() ?: return BriefingSchedule()
        return BriefingSchedule(
            enabled = node.path("enabled").asBoolean(false),
            morningMinute = validMinute(node, "morningMinute", BRIEFING_MORNING_MINUTE),
            eveningMinute = validMinute(node, "eveningMinute", BRIEFING_EVENING_MINUTE),
            zone = resolvedZone(node.path("zone").asText(null)),
        )
    }

    fun dueBriefing(now: Instant, schedule: BriefingSchedule): DueBriefing? {
        if (!schedule.enabled) return null
        val local = now.atZone(schedule.zone)
        val slots = listOf(schedule.morningMinute to "morning", schedule.eveningMinute to "evening")
        for ((minute, kind) in slots) {
            val start = local.toLocalDate().atTime(minute / 60, minute % 60).atZone(schedule.zone)
            if (!now.isBefore(start.toInstant()) && now.isBefore(start.plusHours(SLOT_WINDOW_HOURS).toInstant())) {
                val weekend = kind == "morning" &&
                    (local.dayOfWeek == DayOfWeek.SATURDAY || local.dayOfWeek == DayOfWeek.SUNDAY)
                return DueBriefing(date = local.toLocalDate(), kind = kind, weekend = weekend)
            }
        }
        return null
    }

    private fun validMinute(node: com.fasterxml.jackson.databind.JsonNode, field: String, fallback: Int): Int {
        val child = node.path(field)
        val value = child.asInt(-1)
        return if (child.isNumber && value in 0 until MINUTES_PER_DAY) value else fallback
    }

    private fun resolvedZone(raw: String?): ZoneId {
        if (raw.isNullOrBlank()) return ZoneOffset.UTC
        return if (raw in ZoneId.getAvailableZoneIds()) ZoneId.of(raw) else ZoneOffset.UTC
    }
}
