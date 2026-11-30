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
    fun `hourly cap blocks a third request until the window rolls`() {
        var now = Instant.parse("2026-11-28T12:00:00Z")
        val limiter = ResolutionRateLimiter({ now }, 0L, 1_000L, 10, 3_600_000L, 2)

        assertTrue(limiter.tryAcquire("one.example", now))
        assertTrue(limiter.tryAcquire("two.example", now))
        assertEquals(3_600_000L, limiter.delayMs("three.example", now))
        assertFalse(limiter.tryAcquire("three.example", now))

        now = now.plusSeconds(3_600)
        assertTrue(limiter.tryAcquire("three.example", now))
    }

    @Test
    fun `fixed host window resets instead of sliding with each request`() {
        var now = Instant.parse("2026-11-28T12:00:00Z")
        val limiter = ResolutionRateLimiter({ now }, 0L, 1_000L, 2)

        assertTrue(limiter.tryAcquire("one.example", now))
        now = now.plusMillis(900)
        assertTrue(limiter.tryAcquire("one.example", now))
        now = now.plusMillis(100)
        assertTrue(limiter.tryAcquire("one.example", now))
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
