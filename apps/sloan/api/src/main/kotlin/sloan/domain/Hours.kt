package sloan.domain
import java.time.DayOfWeek
import java.time.Instant
import java.time.LocalTime
import java.time.ZoneId

private val NY: ZoneId = ZoneId.of("America/New_York")
private val DAILY_PAUSE_START: LocalTime = LocalTime.of(20, 0)
private val DAILY_PAUSE_END: LocalTime = LocalTime.of(21, 0)
private val LATE_CLOSE: LocalTime = LocalTime.of(20, 0)
private val SUNDAY_OPEN: LocalTime = LocalTime.of(21, 0)
private const val MAX_MINUTES_TO_SCAN = 8 * 24 * 60

fun isCryptoSymbol(symbol: String): Boolean = symbol.uppercase().endsWith("-USD")

fun isMarketOpen(symbol: String, nowMs: Long): Boolean = isCryptoSymbol(symbol) || isUsEquityMarketOpen(nowMs)

fun isNyseOpen(nowMs: Long): Boolean = isUsEquityMarketOpen(nowMs)

fun isUsEquityMarketOpen(nowMs: Long): Boolean {
    val zdt = Instant.ofEpochMilli(nowMs).atZone(NY)
    val day = zdt.dayOfWeek
    if (day == DayOfWeek.SATURDAY) return false
    val t = zdt.toLocalTime()
    if (day == DayOfWeek.SUNDAY) return !t.isBefore(SUNDAY_OPEN)
    if (day == DayOfWeek.FRIDAY) return t.isBefore(LATE_CLOSE)
    return !isDailyPause(t)
}

fun nextNyseOpen(nowMs: Long): Long = nextUsEquityMarketOpen(nowMs)

fun nextUsEquityMarketOpen(nowMs: Long): Long {
    if (isUsEquityMarketOpen(nowMs)) return nowMs
    val start = Instant.ofEpochMilli(nowMs).atZone(NY).withSecond(0).withNano(0)
    val nowMinuteMs = start.toInstant().toEpochMilli()
    for (offset in 0..MAX_MINUTES_TO_SCAN) {
        val candidate = start.plusMinutes(offset.toLong())
        val candidateMs = candidate.toInstant().toEpochMilli()
        if (candidateMs <= nowMinuteMs) continue
        if (isUsEquityMarketOpen(candidateMs)) return candidateMs
    }
    return nowMs
}

private fun isDailyPause(time: LocalTime): Boolean = !time.isBefore(DAILY_PAUSE_START) && time.isBefore(DAILY_PAUSE_END)
