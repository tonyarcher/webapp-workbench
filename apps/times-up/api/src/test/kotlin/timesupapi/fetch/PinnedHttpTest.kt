package timesupapi.fetch

import java.io.ByteArrayInputStream
import java.io.EOFException
import java.io.IOException
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue

private val CRLF = String(charArrayOf('\r', '\n'))

/** Pure parsing/targeting tests for the pinned exchange: streams in memory, no sockets. */
class PinnedHttpTest {
    private fun stream(text: String) = ByteArrayInputStream(text.toByteArray(Charsets.ISO_8859_1))

    @Test
    fun targetDefaultsPortsAndPaths() {
        val secure = targetOf("https://example.com/feed?x=1", allowLocal = false)
        assertEquals(443, secure.port)
        assertEquals(true, secure.tls)
        assertEquals("example.com", secure.authority)
        assertEquals("/feed?x=1", secure.requestTarget)
        val plain = targetOf("http://example.com:8080", allowLocal = false)
        assertEquals(8080, plain.port)
        assertEquals("example.com:8080", plain.authority)
        assertEquals("/", plain.requestTarget)
    }

    @Test
    fun targetBracketsIpv6Host() {
        val target = targetOf("https://[2001:4860:4860::8888]/feed", allowLocal = false)
        assertEquals("[2001:4860:4860::8888]", target.authority)
    }

    @Test
    fun targetRejectsUserinfo() {
        assertFailsWith<IllegalArgumentException> { targetOf("https://user:pass@example.com/feed", allowLocal = false) }
    }

    @Test
    fun readsContentLengthResponse() {
        val raw = "HTTP/1.1 200 OK${CRLF}Content-Length: 5${CRLF}ETag: e1${CRLF}${CRLF}hello"
        val resp = readResponse(stream(raw), 1024)
        assertEquals(200, resp.status)
        assertEquals("hello", resp.body.decodeToString())
        assertEquals(listOf("e1"), resp.headers["etag"])
    }

    @Test
    fun readsChunkedResponseWithTrailers() {
        val raw = "HTTP/1.1 200 OK${CRLF}Transfer-Encoding: chunked${CRLF}$CRLF" +
            "5${CRLF}hello${CRLF}6;ext=1$CRLF world${CRLF}0${CRLF}X-Trailer: t${CRLF}$CRLF"
        val resp = readResponse(stream(raw), 1024)
        assertEquals("hello world", resp.body.decodeToString())
    }

    @Test
    fun noBodyStatusesHaveEmptyBody() {
        val notModified = readResponse(stream("HTTP/1.1 304 Not Modified${CRLF}Content-Length: 9${CRLF}$CRLF"), 1024)
        assertEquals(304, notModified.status)
        assertEquals(0, notModified.body.size)
        val noContent = readResponse(stream("HTTP/1.1 204 No Content${CRLF}$CRLF"), 1024)
        assertEquals(0, noContent.body.size)
    }

    @Test
    fun emptyResponseIsEof() {
        assertFailsWith<EOFException> { readResponse(stream(""), 1024) }
    }

    @Test
    fun badStatusLineIsIoFailure() {
        assertFailsWith<IOException> { readResponse(stream("garbage\r\n\r\n"), 1024) }
    }

    @Test
    fun oversizedContentLengthIsRejectedBeforeReading() {
        val raw = "HTTP/1.1 200 OK${CRLF}Content-Length: 99999${CRLF}${CRLF}short"
        assertFailsWith<BodyTooLargeException> { readResponse(stream(raw), 1024) }
    }

    @Test
    fun negativeContentLengthIsRejected() {
        val raw = "HTTP/1.1 200 OK${CRLF}Content-Length: -1${CRLF}$CRLF"
        assertFailsWith<InvalidHttpResponseException> { readResponse(stream(raw), 1024) }
    }

    @Test
    fun oversizedChunkedBodyIsRejected() {
        val raw = "HTTP/1.1 200 OK${CRLF}Transfer-Encoding: chunked${CRLF}$CRLF" +
            "10${CRLF}0123456789abcdef${CRLF}0${CRLF}$CRLF"
        assertFailsWith<BodyTooLargeException> { readResponse(stream(raw), 8) }
    }

    @Test
    fun requestHeadBuildsGetLines() {
        val target = targetOf("https://example.com/feed?x=1", allowLocal = false)
        val head = requestHead("GET", target, mapOf("User-Agent" to "test-agent"))
        assertTrue(head.startsWith("GET /feed?x=1 HTTP/1.1\r\nHost: example.com\r\n"), head)
        assertTrue(head.contains("User-Agent: test-agent"), head)
        assertTrue(head.endsWith("\r\n\r\n"), head)
    }

    @Test
    fun requestHeadDoesNotDuplicateExistingHeaders() {
        val target = targetOf("https://example.com/feed", allowLocal = false)
        val head = requestHead("GET", target, mapOf("Host" to "other.example", "Accept" to "text/html"))
        assertEquals(1, "Host:".toRegex().findAll(head).count())
        assertTrue(head.contains("Host: example.com"), head)
        assertTrue(head.contains("Accept: text/html"), head)
    }

    @Test
    fun requestHeadRejectsHeaderInjection() {
        val target = targetOf("https://example.com/feed", allowLocal = false)
        assertFailsWith<IllegalArgumentException> {
            requestHead("GET", target, mapOf("X-Test" to "ok\r\nInjected: yes"))
        }
        assertFailsWith<IllegalArgumentException> {
            requestHead("GET", target, mapOf("X-Test\r\nInjected" to "yes"))
        }
    }

    @Test
    fun requestHeadPostCarriesContentLines() {
        val target = targetOf("https://example.com/hook", allowLocal = false)
        val head = requestHead(
            "POST",
            target,
            emptyMap(),
            listOf("Content-Type: application/json", "Content-Length: 2"),
        )
        assertTrue(head.startsWith("POST /hook HTTP/1.1"), head)
        assertTrue(head.contains("Content-Type: application/json"), head)
        assertTrue(head.contains("Content-Length: 2"), head)
    }

    @Test
    fun deadlineStreamReadsWithinDeadline() {
        val socket: java.net.Socket = org.mockito.kotlin.mock()
        val timed = DeadlineInputStream(
            ByteArrayInputStream("hi".toByteArray()),
            socket,
            System.nanoTime() + 60_000_000_000L,
        )
        assertEquals('h'.code, timed.read())
    }

    @Test
    fun deadlineStreamExpiredThrows() {
        val socket: java.net.Socket = org.mockito.kotlin.mock()
        val timed = DeadlineInputStream(ByteArrayInputStream("hi".toByteArray()), socket, System.nanoTime() - 1)
        assertFailsWith<java.net.SocketTimeoutException> { timed.read() }
    }

    @Test
    fun sendPinnedExpiredDeadlineThrowsBeforeConnect() {
        val resolver =
            PublicDnsResolver(allowLocal = true, resolve = { arrayOf(java.net.InetAddress.getByName("127.0.0.1")) })
        assertFailsWith<java.net.SocketTimeoutException> {
            sendPinned("http://127.0.0.1:9/feed", resolver, 0, emptyMap(), 1024)
        }
    }

    @Test
    fun sendPinnedClosedPortThrowsIo() {
        val resolver =
            PublicDnsResolver(allowLocal = true, resolve = { arrayOf(java.net.InetAddress.getByName("127.0.0.1")) })
        assertFailsWith<java.io.IOException> {
            sendPinned("http://127.0.0.1:1/feed", resolver, 2_000, emptyMap(), 1024)
        }
    }

    @Test
    fun openSocketNonTlsReturnsRawSocket() {
        val raw: java.net.Socket = org.mockito.kotlin.mock()
        val target = targetOf("http://example.com/feed", allowLocal = false)
        assertEquals(raw, openSocket(raw, target, System.nanoTime() + 60_000_000_000L))
    }
}
