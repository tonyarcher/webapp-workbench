package timesupapi.webhooks

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import timesupapi.fetch.PinnedResponse
import timesupapi.fetch.PinnedTransport
import timesupapi.fetch.PublicDnsResolver
import java.io.IOException

/** Records the last request and answers canned statuses; no sockets. */
private class FakeTransport(var status: Int = 202, var failWith: Throwable? = null) : PinnedTransport {
    var url: String? = null
    var headers: Map<String, String> = emptyMap()
    var body: ByteArray = ByteArray(0)
    var contentType: String? = null

    override fun post(
        url: String,
        resolver: PublicDnsResolver,
        timeoutMs: Long,
        headers: Map<String, String>,
        body: ByteArray,
        maxBytes: Int,
        contentType: String,
    ): PinnedResponse {
        this.url = url
        this.headers = headers
        this.body = body
        this.contentType = contentType
        failWith?.let { throw it }
        return PinnedResponse(status, emptyMap(), ByteArray(0))
    }

    override fun get(
        url: String,
        resolver: PublicDnsResolver,
        timeoutMs: Long,
        headers: Map<String, String>,
        maxBytes: Int,
    ): PinnedResponse = throw UnsupportedOperationException("GET unused")
}

class WebhookSenderTest {
    @Test
    fun postsSignedBody() {
        val transport = FakeTransport(status = 202)
        val sender = WebhookSender(transport = transport)
        val status = sender.post(
            "https://hooks.example.com/hook",
            """{"event":"board.entry_added"}""",
            "abc123",
            "evt-1",
        )
        assertEquals(202, status)
        assertEquals("abc123", transport.headers["X-TimesUp-Signature"])
        assertEquals("evt-1", transport.headers["X-TimesUp-Event-Id"])
        assertTrue(transport.body.decodeToString().contains("board.entry_added"), transport.body.decodeToString())
    }

    @Test
    fun postFormUsesFormContentTypeAndNoSignatureHeaders() {
        val transport = FakeTransport(status = 204)
        val sender = WebhookSender(transport = transport)
        val status = sender.postForm("https://hub.example.com/push", "hub.mode=subscribe&hub.topic=x")
        assertEquals(204, status)
        assertEquals("application/x-www-form-urlencoded", transport.contentType)
        assertTrue(transport.headers.isEmpty(), transport.headers.toString())
    }

    @Test
    fun transportFailurePropagates() {
        val transport = FakeTransport(failWith = IOException("down"))
        val sender = WebhookSender(transport = transport)
        try {
            sender.post("https://hooks.example.com/hook", "{}", "s", "e")
            kotlin.test.assertTrue(false, "expected IOException")
        } catch (err: IOException) {
            assertEquals("down", err.message)
        }
    }
}
