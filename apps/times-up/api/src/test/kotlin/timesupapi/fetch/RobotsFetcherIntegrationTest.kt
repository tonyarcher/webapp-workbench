package timesupapi.fetch

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

class RobotsFetcherIntegrationTest {
    @Test
    fun `page and feed fetchers stop before a disallowed request`() {
        var calls = 0
        val counting = FakePinnedTransport { _, _ ->
            calls++
            fakeResponse(200, "ok".toByteArray())
        }
        val robots = RobotsGate(
            object : RobotsFetcher {
                override fun fetch(origin: String) = RobotsResponse(200, "User-agent: *\nDisallow: /private")
            },
        )
        val base = "https://example.com/private"
        assertFailsWith<IllegalStateException> {
            HttpPageFetcher(allowLocal = true, robots = robots, transport = counting).fetchHtml(base)
        }
        assertFailsWith<IllegalStateException> {
            HttpFeedFetcher(allowLocal = true, robots = robots, transport = counting).fetch(base)
        }
        assertEquals(0, calls)
    }

    @Test
    fun robotsFetcherReadsRobotsTxtThroughTransport() {
        val transport = FakePinnedTransport { _, _ ->
            fakeResponse(200, "User-agent: *\nDisallow: /tmp".toByteArray())
        }
        val fetcher = HttpRobotsFetcher(allowLocal = true, transport = transport)
        val response = fetcher.fetch("https://example.com")
        assertEquals(200, response.status)
        assertEquals("User-agent: *\nDisallow: /tmp", response.text)
        assertEquals("https://example.com/robots.txt", transport.requests.single().first)
    }
}
