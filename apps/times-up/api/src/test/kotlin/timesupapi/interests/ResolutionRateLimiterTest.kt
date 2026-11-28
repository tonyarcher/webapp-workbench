package timesupapi.interests

import java.time.Instant
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class ResolutionRateLimiterTest {
    @Test
    fun `per-host fixed window blocks immediate second request`() {
        var now = Instant.parse("2026-11-28T12:00:00Z")
        val limiter = ResolutionRateLimiter({ now }, 0L, 1_000L, 1)

        assertTrue(limiter.tryAcquire("news.google.com", now))
        assertEquals(1_000L, limiter.delayMs("news.google.com", now))
        assertFalse(limiter.tryAcquire("news.google.com", now))

        now = now.plusSeconds(1)
        assertTrue(limiter.tryAcquire("news.google.com", now))
    }

    @Test
    fun `global minimum delay applies across hosts`() {
        val now = Instant.parse("2026-11-28T12:00:00Z")
        val limiter = ResolutionRateLimiter({ now }, 200L, 1_000L, 1)

        assertTrue(limiter.tryAcquire("one.example", now))
        assertEquals(200L, limiter.delayMs("two.example", now))
        assertFalse(limiter.tryAcquire("two.example", now))
    }
}
