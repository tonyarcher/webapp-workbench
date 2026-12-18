package sloan.domain
import java.time.DayOfWeek
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import java.time.ZonedDateTime

/** Scheduling delays are given in minutes. */
private const val MS_PER_MINUTE = 60_000L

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

fun expiresAtForOrder(symbol: String, executeAt: Long): Long {
    if (isCryptoSymbol(symbol)) return expiresAtForCrypto(executeAt)
    return expiresAtForEquity(executeAt)
}

fun expiresAtForOrder(executeAt: Long): Long = expiresAtForEquity(executeAt)

fun asapExecuteAt(symbol: String, nowMs: Long, delayMinutes: Int): Long {
    if (isCryptoSymbol(symbol)) return nowMs + delayMinutes * MS_PER_MINUTE
    return nextUsEquityMarketOpen(nowMs + delayMinutes * MS_PER_MINUTE)
}

fun asapExecuteAt(nowMs: Long, delayMinutes: Int): Long = nextUsEquityMarketOpen(nowMs + delayMinutes * MS_PER_MINUTE)

private fun isDailyPause(time: LocalTime): Boolean = !time.isBefore(DAILY_PAUSE_START) && time.isBefore(DAILY_PAUSE_END)

private fun expiresAtForEquity(executeAt: Long): Long {
    val effective = if (isUsEquityMarketOpen(executeAt)) executeAt else nextUsEquityMarketOpen(executeAt)
    val zdt = Instant.ofEpochMilli(effective).atZone(NY)
    val closeDay = tradeDate(zdt)
    return closeDay.atTime(LATE_CLOSE).atZone(NY).toInstant().toEpochMilli()
}

private fun tradeDate(zdt: ZonedDateTime): LocalDate {
    val day = zdt.dayOfWeek
    val time = zdt.toLocalTime()
    if (day == DayOfWeek.SUNDAY) return zdt.toLocalDate().plusDays(1)
    if (day == DayOfWeek.SATURDAY) return nextSunday(zdt.toLocalDate()).plusDays(1)
    if (day == DayOfWeek.FRIDAY) return zdt.toLocalDate()
    if (time.isBefore(DAILY_PAUSE_START)) return zdt.toLocalDate()
    return zdt.toLocalDate().plusDays(1)
}

private fun nextSunday(date: LocalDate): LocalDate {
    var d = date
    while (d.dayOfWeek != DayOfWeek.SUNDAY) d = d.plusDays(1)
    return d
}

private fun expiresAtForCrypto(executeAt: Long): Long {
    val day = Instant.ofEpochMilli(executeAt).atZone(NY).toLocalDate()
    return day.plusDays(1).atTime(LocalTime.MIDNIGHT).atZone(NY).toInstant().toEpochMilli() - 1
}
