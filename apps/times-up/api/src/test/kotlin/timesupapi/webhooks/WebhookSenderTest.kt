package timesupapi.webhooks

import com.sun.net.httpserver.HttpServer
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import timesupapi.fetch.PublicDnsResolver
import java.net.InetAddress
import java.net.InetSocketAddress

class WebhookSenderTest {
    private class Capture {
        var signature: String? = null
        var eventId: String? = null
        var body: String = ""
    }

    private fun serve(capture: Capture): HttpServer {
        val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
        server.createContext("/hook") { exchange ->
            capture.signature = exchange.requestHeaders.getFirst("X-TimesUp-Signature")
            capture.eventId = exchange.requestHeaders.getFirst("X-TimesUp-Event-Id")
            capture.body = exchange.requestBody.readBytes().decodeToString()
            exchange.sendResponseHeaders(202, -1)
            exchange.close()
        }
        server.start()
        return server
    }

    @Test
    fun postsSignedBodyToLocalServer() {
        val capture = Capture()
        val server = serve(capture)
        try {
            val resolver =
                PublicDnsResolver(allowLocal = true, resolve = { arrayOf(InetAddress.getByName("127.0.0.1")) })
            val sender = WebhookSender(resolver = resolver)
            val status = sender.post(
                "http://127.0.0.1:${server.address.port}/hook",
                """{"event":"board.entry_added"}""",
                "abc123",
                "evt-1",
            )
            assertEquals(202, status)
            assertEquals("abc123", capture.signature)
            assertEquals("evt-1", capture.eventId)
            assertTrue(capture.body.contains("board.entry_added"), capture.body)
        } finally {
            server.stop(0)
        }
    }
}
