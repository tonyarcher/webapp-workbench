package timesupapi.fetch

import java.time.Clock
import java.time.Duration
import java.time.Instant
import java.time.ZoneId
import java.time.ZoneOffset
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class RobotsGateTest {
    private val start = Instant.parse("2026-11-28T12:00:00Z")

    @Test
    fun `longest allow and disallow rules win with wildcard paths`() {
        val gate = gate(
            """
            User-agent: *
            Disallow: /private
            Allow: /private/public
            Disallow: /*.pdf$
            """.trimIndent(),
        )

        assertFalse(gate.beforeRequest("https://example.com/private/secret"))
        assertTrue(gate.beforeRequest("https://example.com/private/public/ok"))
        assertFalse(gate.beforeRequest("https://example.com/report.pdf"))
        assertTrue(gate.beforeRequest("https://example.com/report.pdf?download=1"))
    }

    @Test
    fun `youtube feed path is exempt from robots disallow`() {
        val gate = gate(
            """
            User-agent: *
            Disallow: /
            """.trimIndent(),
        )
        assertTrue(gate.beforeRequest("https://www.youtube.com/feeds/videos.xml?channel_id=UC12345678901234567890ab"))
        assertFalse(gate.beforeRequest("https://www.youtube.com/watch?v=abc"))
    }

    @Test
    fun `specific user agent overrides wildcard rules`() {
        val gate = gate(
            """
            User-agent: *
            Disallow: /

            User-agent: TimesUp
            Allow: /
            """.trimIndent(),
        )

        assertTrue(gate.beforeRequest("https://example.com/anything"))
    }

    @Test
    fun `policies cache and client errors fail closed`() {
        var calls = 0
        val clock = MutableClock(start)
        val gate = RobotsGate(
            object : RobotsFetcher {
                override fun fetch(origin: String): RobotsResponse {
                    calls++
                    return RobotsResponse(200, "User-agent: *\nDisallow: /blocked")
                }
            },
            clock,
        )
        assertFalse(gate.beforeRequest("https://example.com/blocked"))
        assertFalse(gate.beforeRequest("https://example.com/blocked/again"))
        assertEquals(1, calls)
        clock.now = clock.now.plus(Duration.ofHours(2))
        assertFalse(gate.beforeRequest("https://example.com/blocked"))
        assertEquals(2, calls)

        val missing = gate(RobotsResponse(404, "not found"))
        val failed = gate(RobotsResponse(500, "down"))
        assertTrue(missing.beforeRequest("https://example.com/ok"))
        assertFalse(failed.beforeRequest("https://example.com/ok"))
    }

    @Test
    fun `empty unrelated and malformed robot blocks fail open`() {
        assertTrue(gate("User-agent: Other\nDisallow: /").beforeRequest("https://example.com/ok"))
        assertTrue(gate("Disallow: /").beforeRequest("https://example.com/ok"))
        assertTrue(gate("User-agent: *\nDisallow:\nAllow:").beforeRequest("https://example.com/ok"))
        assertTrue(gate("User-agent: *\nCrawl-delay: nope").beforeRequest("https://example.com/ok"))
    }

    @Test
    fun `leading blanks malformed lines and late agents are handled`() {
        val gate = gate(
            """
User-agent: *
malformed
Disallow: /blocked
User-agent: Other
Allow: /

""",
        )
        assertFalse(gate.beforeRequest("https://example.com/blocked"))
        assertTrue(gate.beforeRequest("https://example.com/open"))
    }

    @Test
    fun `invalid origins and robot failures deny while root and ports work`() {
        val throwing = RobotsGate(
            object : RobotsFetcher {
                override fun fetch(origin: String): RobotsResponse = error("offline")
            },
        )
        assertFalse(throwing.beforeRequest("not a url"))
        assertFalse(throwing.beforeRequest("https://example.com/ok"))
        assertFalse(gate("User-agent: *\nDisallow: /").beforeRequest("https://example.com"))
        assertTrue(gate("User-agent: *\nAllow: /").beforeRequest("https://example.com:8443/ok"))
    }

    @Test
    fun `crawl delay spaces requests for one origin`() {
        val clock = MutableClock(start)
        val sleeps = mutableListOf<Long>()
        val gate = RobotsGate(
            object : RobotsFetcher {
                override fun fetch(origin: String) = RobotsResponse(200, "User-agent: *\nCrawl-delay: 2")
            },
            clock,
            sleeper = { delay ->
                sleeps.add(delay)
                clock.now = clock.now.plusMillis(delay)
            },
        )

        assertTrue(gate.beforeRequest("https://example.com/one"))
        assertTrue(gate.beforeRequest("https://example.com/two"))

        assertEquals(listOf(2_000L), sleeps)
    }

    @Test
    fun `absurd crawl delays are capped so one origin cannot pin a thread`() {
        val clock = MutableClock(start)
        val sleeps = mutableListOf<Long>()
        val gate = RobotsGate(
            object : RobotsFetcher {
                override fun fetch(origin: String) = RobotsResponse(200, "User-agent: *\nCrawl-delay: 120")
            },
            clock,
            sleeper = { delay ->
                sleeps.add(delay)
                clock.now = clock.now.plusMillis(delay)
            },
        )

        assertTrue(gate.beforeRequest("https://example.com/one"))
        assertTrue(gate.beforeRequest("https://example.com/two"))

        assertEquals(listOf(10_000L), sleeps)
    }

    private fun gate(text: String): RobotsGate = gate(RobotsResponse(200, text))

    private fun gate(response: RobotsResponse): RobotsGate = RobotsGate(
        object : RobotsFetcher {
            override fun fetch(origin: String) = response
        },
        MutableClock(start),
    )

    private class MutableClock(var now: Instant) : Clock() {
        override fun getZone(): ZoneId = ZoneOffset.UTC
        override fun withZone(zone: ZoneId): Clock = this
        override fun instant(): Instant = now
    }
}
