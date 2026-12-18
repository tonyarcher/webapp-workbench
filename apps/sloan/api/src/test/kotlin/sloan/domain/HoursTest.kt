package sloan.domain

import java.time.Instant
import java.time.ZoneId
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class HoursTest {
    @Test
    fun openTimeReturnsNow() {
        val now = Instant.parse("2024-01-03T15:00:00Z").toEpochMilli()
        assertEquals(now, nextNyseOpen(now))
        assertTrue(isNyseOpen(now))
    }

    @Test
    fun earlySessionIsOpen() {
        val now = Instant.parse("2024-01-03T13:00:00Z").toEpochMilli()
        assertTrue(isUsEquityMarketOpen(now))
        assertEquals(now, nextNyseOpen(now))
    }

    @Test
    fun fridayLateSessionIsOpen() {
        val now = Instant.parse("2024-01-05T21:30:00Z").toEpochMilli()
        val z = Instant.ofEpochMilli(now).atZone(ZoneId.of("America/New_York"))
        assertEquals(16, z.hour)
        assertTrue(isUsEquityMarketOpen(now))
    }

    @Test
    fun fridayAfterCloseWaitsForSundayOpen() {
        val now = Instant.parse("2024-01-06T01:30:00Z").toEpochMilli()
        val next = nextNyseOpen(now)
        val z = Instant.ofEpochMilli(next).atZone(ZoneId.of("America/New_York"))
        assertEquals(21, z.hour)
        assertEquals(0, z.minute)
        assertEquals(java.time.DayOfWeek.SUNDAY, z.dayOfWeek)
    }

    @Test
    fun dailyPauseIsClosed() {
        val now = Instant.parse("2024-01-04T01:30:00Z").toEpochMilli()
        val z = Instant.ofEpochMilli(now).atZone(ZoneId.of("America/New_York"))
        assertEquals(20, z.hour)
        assertEquals(30, z.minute)
        assertFalse(isUsEquityMarketOpen(now))
    }

    @Test
    fun dailyPauseRollsToNinePm() {
        val now = Instant.parse("2024-01-04T01:30:00Z").toEpochMilli()
        val next = nextNyseOpen(now)
        val z = Instant.ofEpochMilli(next).atZone(ZoneId.of("America/New_York"))
        assertEquals(21, z.hour)
        assertEquals(0, z.minute)
        assertEquals(3, z.dayOfMonth)
    }

    @Test
    fun sundayBeforeOpenIsClosed() {
        val now = Instant.parse("2024-01-07T20:00:00Z").toEpochMilli()
        assertFalse(isUsEquityMarketOpen(now))
        val next = nextNyseOpen(now)
        val z = Instant.ofEpochMilli(next).atZone(ZoneId.of("America/New_York"))
        assertEquals(java.time.DayOfWeek.SUNDAY, z.dayOfWeek)
        assertEquals(21, z.hour)
        assertEquals(0, z.minute)
    }

    @Test
    fun cryptoIsAlwaysOpen() {
        val sunday = Instant.parse("2024-01-07T15:00:00Z").toEpochMilli()
        assertTrue(isCryptoSymbol("BTC-USD"))
        assertTrue(isCryptoSymbol("doge-usd"))
        assertFalse(isCryptoSymbol("AAPL"))
        assertTrue(isMarketOpen("BTC-USD", sunday))
        assertFalse(isMarketOpen("AAPL", sunday))
    }

    @Test
    fun asapExecuteForCryptoUsesDelayOnly() {
        val now = Instant.parse("2024-01-07T15:00:00Z").toEpochMilli()
        val next = asapExecuteAt("BTC-USD", now, 15)
        assertEquals(now + 15 * 60_000L, next)
    }

    @Test
    fun expiresAtForCryptoUsesEndOfNyDay() {
        val exec = Instant.parse("2024-01-03T15:00:00Z").toEpochMilli()
        val expires = expiresAtForOrder("BTC-USD", exec)
        val z = Instant.ofEpochMilli(expires).atZone(ZoneId.of("America/New_York"))
        assertEquals(23, z.hour)
        assertEquals(59, z.minute)
    }

    @Test
    fun expiresAtForEquityUsesLateClose() {
        val exec = Instant.parse("2024-01-03T15:00:00Z").toEpochMilli()
        val expires = expiresAtForOrder("AAPL", exec)
        val z = Instant.ofEpochMilli(expires).atZone(ZoneId.of("America/New_York"))
        assertEquals(20, z.hour)
        assertEquals(0, z.minute)
        assertEquals(3, z.dayOfMonth)
    }

    @Test
    fun eveningSessionOrderExpiresNextTradeDateClose() {
        val exec = Instant.parse("2024-01-04T02:30:00Z").toEpochMilli()
        val zExec = Instant.ofEpochMilli(exec).atZone(ZoneId.of("America/New_York"))
        assertEquals(21, zExec.hour)
        assertEquals(30, zExec.minute)
        val expires = expiresAtForOrder("AAPL", exec)
        val z = Instant.ofEpochMilli(expires).atZone(ZoneId.of("America/New_York"))
        assertEquals(20, z.hour)
        assertEquals(0, z.minute)
        assertEquals(4, z.dayOfMonth)
    }

    @Test
    fun saturdayExecuteAtExpiresAfterSundayOpen() {
        val exec = Instant.parse("2024-01-06T18:00:00Z").toEpochMilli()
        val expires = expiresAtForOrder("AAPL", exec)
        val z = Instant.ofEpochMilli(expires).atZone(ZoneId.of("America/New_York"))
        assertEquals(java.time.DayOfWeek.MONDAY, z.dayOfWeek)
        assertEquals(20, z.hour)
        assertEquals(0, z.minute)
        assertEquals(8, z.dayOfMonth)
    }

    @Test
    fun pauseExecuteAtUsesNextSessionTradeDate() {
        val exec = Instant.parse("2024-01-04T01:30:00Z").toEpochMilli()
        val expires = expiresAtForOrder("AAPL", exec)
        val z = Instant.ofEpochMilli(expires).atZone(ZoneId.of("America/New_York"))
        assertEquals(java.time.DayOfWeek.THURSDAY, z.dayOfWeek)
        assertEquals(20, z.hour)
        assertEquals(0, z.minute)
        assertEquals(4, z.dayOfMonth)
    }

    @Test
    fun fridayEveningIsClosed() {
        val now = Instant.parse("2024-01-06T01:30:00Z").toEpochMilli()
        assertFalse(isUsEquityMarketOpen(now))
    }
}
