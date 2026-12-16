package sloan

import sloan.trading.AccountService
import sloan.trading.FakeGameStore
import sloan.trading.FakeProvider
import sloan.trading.TradingService
import java.time.Clock
import kotlin.test.Test
import kotlin.test.assertEquals

class SettingsTest {
    @Test
    fun defaultsPortAndService() {
        val s = settingsFromEnv(emptyMap())
        assertEquals(3005, s.port)
        assertEquals("", s.databaseUrl)
        assertEquals("info", s.logLevel)
        assertEquals("sloan-api", s.service)
        assertEquals("yahoo", s.provider)
    }
}
