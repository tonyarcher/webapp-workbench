package sloan.domain

import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZonedDateTime

private const val MS_PER_MINUTE = 60_000L
private val NY: java.time.ZoneId = java.time.ZoneId.of("America/New_York")
private val DAILY_PAUSE_START: LocalTime = LocalTime.of(20, 0)
private val LATE_CLOSE: LocalTime = LocalTime.of(20, 0)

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

private fun expiresAtForEquity(executeAt: Long): Long {
    val effective = if (isUsEquityMarketOpen(executeAt)) executeAt else nextUsEquityMarketOpen(executeAt)
    val zdt = Instant.ofEpochMilli(effective).atZone(NY)
    val closeDay = tradeDate(zdt)
    return closeDay.atTime(LATE_CLOSE).atZone(NY).toInstant().toEpochMilli()
}

private fun tradeDate(zdt: ZonedDateTime): LocalDate {
    val day = zdt.dayOfWeek
    val time = zdt.toLocalTime()
    if (day == java.time.DayOfWeek.SUNDAY) return zdt.toLocalDate().plusDays(1)
    if (day == java.time.DayOfWeek.SATURDAY) return nextSunday(zdt.toLocalDate()).plusDays(1)
    if (day == java.time.DayOfWeek.FRIDAY) return zdt.toLocalDate()
    if (time.isBefore(DAILY_PAUSE_START)) return zdt.toLocalDate()
    return zdt.toLocalDate().plusDays(1)
}

private fun nextSunday(date: LocalDate): LocalDate {
    var d = date
    while (d.dayOfWeek != java.time.DayOfWeek.SUNDAY) d = d.plusDays(1)
    return d
}

private fun expiresAtForCrypto(executeAt: Long): Long {
    val day = Instant.ofEpochMilli(executeAt).atZone(NY).toLocalDate()
    return day.plusDays(1).atTime(LocalTime.MIDNIGHT).atZone(NY).toInstant().toEpochMilli() - 1
}
