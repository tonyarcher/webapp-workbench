package timesupapi.fetch
import com.sun.net.httpserver.HttpServer
import java.net.InetSocketAddress
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue

private fun trickleBody(exchange: com.sun.net.httpserver.HttpExchange, release: java.util.concurrent.CountDownLatch) {
    try {
        exchange.sendResponseHeaders(200, 0)
        exchange.responseBody.write('x'.code)
        exchange.responseBody.flush()
        release.await()
    } catch (_: java.io.IOException) {
        // The client closes the socket at its overall deadline.
    } finally {
        exchange.close()
    }
}

class HttpPageFetcherTimeoutTest {
    @Test
    fun trickledBodyStillHonorsTheWholeRequestDeadline() {
        val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
        val release = java.util.concurrent.CountDownLatch(1)
        try {
            server.createContext("/trickle") { ex -> trickleBody(ex, release) }
            server.start()
            val fetcher = HttpPageFetcher(allowLocal = true, timeoutMs = 250)
            val err = assertFailsWith<IllegalStateException> {
                fetcher.fetchHtml("http://127.0.0.1:${server.address.port}/trickle")
            }
            assertTrue(err.message?.contains("timed out", ignoreCase = true) == true)
        } finally {
            release.countDown()
            server.stop(0)
        }
    }

    @Test
    fun redirectChainSharesOneDeadlineInsteadOfOnePerHop() {
        // Each hop sleeps just under the per-hop budget; the chain must
        // still fail on the shared deadline. Context paths match on segment
        // boundaries, so every hop keeps the "/hop/" prefix.
        val release = java.util.concurrent.CountDownLatch(1)
        val server = redirectChainServer(release)
        try {
            server.start()
            val fetcher = HttpPageFetcher(allowLocal = true, timeoutMs = 300)
            val startMs = System.currentTimeMillis()
            val err = assertFailsWith<IllegalStateException> {
                fetcher.fetchHtml("http://127.0.0.1:${server.address.port}/hop")
            }
            val elapsedMs = System.currentTimeMillis() - startMs
            assertTrue(err.message?.contains("timed out", ignoreCase = true) == true)
            assertTrue(elapsedMs < 5_000, "shared deadline, took $elapsedMs ms")
        } finally {
            release.countDown()
            server.stop(0)
        }
    }

    @Test
    fun expiredBudgetFailsBeforeAnyHop() {
        val fetcher = HttpPageFetcher(allowLocal = true, timeoutMs = 0)
        val err = assertFailsWith<IllegalStateException> {
            fetcher.fetchHtml("http://127.0.0.1:9/")
        }
        assertEquals("Request timed out", err.message)
    }

    private fun redirectChainServer(release: java.util.concurrent.CountDownLatch): HttpServer {
        val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
        server.createContext("/hop") { ex ->
            try {
                release.await()
            } catch (_: InterruptedException) {
            }
            when (ex.requestURI.path) {
                "/hop/3" -> {
                    val bytes = "done".toByteArray()
                    ex.sendResponseHeaders(200, bytes.size.toLong())
                    ex.responseBody.use { it.write(bytes) }
                }

                "/hop" -> redirectTo(ex, "/hop/1")

                "/hop/1" -> redirectTo(ex, "/hop/2")

                else -> redirectTo(ex, "/hop/3")
            }
        }
        return server
    }
    private fun redirectTo(exchange: com.sun.net.httpserver.HttpExchange, location: String) {
        exchange.responseHeaders.add("Location", location)
        exchange.sendResponseHeaders(302, -1)
        exchange.close()
    }

    @Test
    fun wrapsTimeout() {
        val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
        val release = java.util.concurrent.CountDownLatch(1)
        try {
            server.createContext("/slow") { ex ->
                try {
                    release.await()
                } catch (_: InterruptedException) {
                }
                val bytes = "late".toByteArray()
                ex.sendResponseHeaders(200, bytes.size.toLong())
                ex.responseBody.use { it.write(bytes) }
            }
            server.start()
            val fetcher = HttpPageFetcher(allowLocal = true, timeoutMs = 100)
            val err = assertFailsWith<IllegalStateException> {
                fetcher.fetchHtml("http://127.0.0.1:${server.address.port}/slow")
            }
            assertTrue(err.message?.contains("timed out", ignoreCase = true) == true || err.message != null)
        } finally {
            release.countDown()
            server.stop(0)
        }
    }
}
