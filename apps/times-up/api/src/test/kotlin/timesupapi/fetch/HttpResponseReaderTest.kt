package timesupapi.fetch

import java.io.BufferedInputStream
import java.io.ByteArrayInputStream
import java.nio.charset.StandardCharsets.ISO_8859_1
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

private const val CRLF = "\r\n"

class HttpResponseReaderTest {
    private fun read(text: String, maxBytes: Int = 1024) =
        readResponse(BufferedInputStream(ByteArrayInputStream(text.toByteArray(ISO_8859_1))), maxBytes)

    @Test
    fun readsSizedAndChunkedBodies() {
        val sized = read("""HTTP/1.1 200 OK${CRLF}Content-Length: 4${CRLF}${CRLF}body""")
        assertContentEquals("body".toByteArray(), sized.body)
        val chunked = read(
            """HTTP/1.1 200 OK${CRLF}Transfer-Encoding: chunked${CRLF}$CRLF""" +
                """2${CRLF}hi${CRLF}1$CRLF!${CRLF}0${CRLF}X: y${CRLF}$CRLF""",
        )
        assertContentEquals("hi!".toByteArray(), chunked.body)
        val noTrailers = read("""HTTP/1.1 200 OK${CRLF}Transfer-Encoding: chunked${CRLF}${CRLF}0$CRLF""")
        assertEquals(0, noTrailers.body.size)
        val notChunked =
            read("""HTTP/1.1 200 OK${CRLF}Transfer-Encoding: gzip${CRLF}Content-Length: 2${CRLF}${CRLF}hi""")
        assertContentEquals("hi".toByteArray(), notChunked.body)
    }

    @Test
    fun bodylessStatusesDoNotReadABody() {
        assertEquals(0, read("HTTP/1.1 204 No Content\r\n\r\nignored").body.size)
        assertEquals(0, read("HTTP/1.1 304 Not Modified\r\n\r\nignored").body.size)
        assertEquals(0, read("HTTP/1.1 100 Continue\r\n\r\nignored").body.size)
    }

    @Test
    fun unknownLengthReadsUntilEof() {
        assertContentEquals("body".toByteArray(), read("HTTP/1.1 200 OK\r\n\r\nbody").body)
    }

    @Test
    fun rejectsOversizedBodiesBeforeAndDuringRead() {
        assertFailsWith<BodyTooLargeException> {
            read("""HTTP/1.1 200 OK${CRLF}Content-Length: 4${CRLF}${CRLF}body""", maxBytes = 3)
        }
        assertFailsWith<BodyTooLargeException> {
            read("HTTP/1.1 200 OK\r\n\r\nbody", maxBytes = 3)
        }
        assertFailsWith<BodyTooLargeException> {
            read(
                """HTTP/1.1 200 OK${CRLF}Transfer-Encoding: chunked${CRLF}${CRLF}4${CRLF}body${CRLF}0${CRLF}$CRLF""",
                maxBytes = 3,
            )
        }
    }

    @Test
    fun rejectsMalformedStatusAndHeaders() {
        assertFailsWith<Exception> { read("") }
        assertFailsWith<Exception> { read("HTTP/1.1 nope\r\n\r\n") }
        assertFailsWith<Exception> { read("""HTTP/1.1 200 OK${CRLF}BadHeader${CRLF}$CRLF""") }
        assertFailsWith<Exception> { read("""HTTP/1.1 200 OK${CRLF}Content-Length: -1${CRLF}$CRLF""") }
    }

    @Test
    fun rejectsHeaderAndLineLimits() {
        val tooMany = buildString {
            append("HTTP/1.1 200 OK\r\n")
            repeat(101) { append("X-$it: y\r\n") }
            append("\r\n")
        }
        assertFailsWith<Exception> { read(tooMany) }
        val tooLarge = """HTTP/1.1 200 OK${CRLF}X: ${"a".repeat(70_000)}${CRLF}$CRLF"""
        assertFailsWith<Exception> { read(tooLarge) }
        val tooManyBytes = buildString {
            append("HTTP/1.1 200 OK\r\n")
            repeat(70) { append("X-$it: ${"a".repeat(1_000)}\r\n") }
            append("\r\n")
        }
        assertFailsWith<Exception> { read(tooManyBytes) }
    }

    @Test
    fun rejectsTruncatedAndMalformedChunks() {
        val prefix = """HTTP/1.1 200 OK${CRLF}Transfer-Encoding: chunked${CRLF}$CRLF"""
        assertFailsWith<Exception> { read(prefix) }
        assertFailsWith<Exception> { read("${prefix}zz\r\n") }
        assertFailsWith<Exception> { read("$prefix-1\r\n") }
        assertFailsWith<Exception> { read("${prefix}4\r\nhi") }
        assertFailsWith<Exception> { read("""HTTP/1.1 200 OK${CRLF}Content-Length: 4${CRLF}${CRLF}hi""") }
    }
}
