package timesupapi.fetch

import com.sun.net.httpserver.HttpServer
import java.net.InetSocketAddress
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

class RobotsFetcherIntegrationTest {
    @Test
    fun `page and feed fetchers stop before a disallowed request`() {
        var calls = 0
        val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
        server.createContext("/") { exchange ->
            calls++
            exchange.sendResponseHeaders(200, -1)
            exchange.close()
        }
        server.start()
        val base = "http://127.0.0.1:${server.address.port}/private"
        val robots = RobotsGate(
            object : RobotsFetcher {
                override fun fetch(origin: String) = RobotsResponse(200, "User-agent: *\nDisallow: /private")
            },
        )
        try {
            assertFailsWith<IllegalStateException> { HttpPageFetcher(true, robots = robots).fetchHtml(base) }
            assertFailsWith<IllegalStateException> { HttpFeedFetcher(true, robots).fetch(base) }
            assertEquals(0, calls)
        } finally {
            server.stop(0)
        }
    }
}
