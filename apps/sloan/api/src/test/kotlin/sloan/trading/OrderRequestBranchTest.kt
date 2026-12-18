package sloan.trading

import sloan.domain.TradingError
import java.util.UUID
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

class OrderRequestBranchTest {
    private val store = FakeGameStore()
    private val user = UUID.randomUUID()

    @Test
    fun asapWhenNull() {
        store.saveConfig(user, sloan.domain.GameConfig(1_000_000L, 0L, "fake"))
        val order =
            placeScheduled(
                store,
                "fake",
                user,
                OrderRequest("AAPL", "buy", 1, null, "market", "GTC", null, null, null),
                1_700_000_000_000L,
            )
        assertEquals("pending", order.status)
    }

    @Test
    fun pastExecutionRejected() {
        store.saveConfig(user, sloan.domain.GameConfig(1_000_000L, 0L, "fake"))
        assertFailsWith<TradingError> {
            placeScheduled(
                store,
                "fake",
                user,
                OrderRequest("AAPL", "buy", 1, 100L, "market", "GTC", null, null, null),
                1_700_000_000_000L,
            )
        }
    }

    @Test
    fun dayExpirySet() {
        store.saveConfig(user, sloan.domain.GameConfig(1_000_000L, 0L, "fake"))
        val order =
            placeScheduled(
                store,
                "fake",
                user,
                OrderRequest("AAPL", "buy", 1, 1_800_000_000_000L, "market", "DAY", null, null, null),
                1_700_000_000_000L,
            )
        val expectedExpiry = java.time.Instant.parse("2027-01-16T01:00:00Z").toEpochMilli()
        assertEquals(expectedExpiry, order.expiresAt)
        val gtc =
            placeScheduled(
                store,
                "fake",
                user,
                OrderRequest("AAPL", "buy", 1, 1_800_000_000_001L, "market", "GTC", null, null, null),
                1_700_000_000_000L,
            )
        assertEquals(null, gtc.expiresAt)
    }

    @Test
    fun cryptoAsapUsesDelayWithoutMarketWait() {
        store.saveConfig(user, sloan.domain.GameConfig(1_000_000L, 0L, "fake"))
        val now = 1_704_639_600_000L
        val order =
            placeScheduled(
                store,
                "fake",
                user,
                OrderRequest("BTC-USD", "buy", 1, null, "market", "GTC", null, null, null),
                now,
            )
        assertEquals(now + 15 * 60_000L, order.executeAt)
    }
}
