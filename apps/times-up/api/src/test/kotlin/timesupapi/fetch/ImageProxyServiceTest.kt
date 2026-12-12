package timesupapi.fetch

import org.junit.jupiter.api.Test
import timesupapi.platform.ApiException
import java.net.InetAddress
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue

class ImageProxyServiceTest {
    private fun service(
        status: Int = 200,
        contentType: String? = "image/png",
        body: ByteArray = ByteArray(16) { it.toByte() },
        failWith: Throwable? = null,
    ): ImageProxyService {
        val transport = FakePinnedTransport { _, _ ->
            failWith?.let { throw it }
            val headers = contentType?.let { mapOf("content-type" to it) } ?: emptyMap()
            fakeResponse(status, body, headers)
        }
        return ImageProxyService(
            resolve = { arrayOf(InetAddress.getByName("127.0.0.1")) },
            allowLocal = true,
            transport = transport,
        )
    }

    @Test
    fun servesImageBytesWithContentType() {
        val body = ByteArray(1024) { it.toByte() }
        val image = service(body = body).fetch("https://example.com/p.png")
        assertEquals("image/png", image.contentType)
        assertTrue(image.bytes.contentEquals(body))
    }

    @Test
    fun rejectsNonImageContent() {
        val err = assertFailsWith<ApiException> {
            service(contentType = "text/html", body = "<p>nope</p>".toByteArray()).fetch("https://example.com/p.html")
        }
        assertEquals(415, err.status.value())
    }

    @Test
    fun mapsUpstreamErrorsToBadGateway() {
        for (status in listOf(404, 500)) {
            val err =
                assertFailsWith<ApiException> { service(status = status).fetch("https://example.com/missing.png") }
            assertEquals(502, err.status.value())
        }
    }

    @Test
    fun missingContentTypeIsRejected() {
        val err = assertFailsWith<ApiException> { service(contentType = null).fetch("https://example.com/blob") }
        assertEquals(415, err.status.value())
    }

    @Test
    fun oversizedBodiesAreRejected() {
        val err = assertFailsWith<ApiException> {
            service(failWith = BodyTooLargeException()).fetch("https://example.com/huge.png")
        }
        assertEquals(413, err.status.value())
    }

    @Test
    fun rejectsBadUrls() {
        val svc = ImageProxyService(transport = FakePinnedTransport { _, _ -> fakeResponse(200) })
        for (raw in listOf("", "notaurl", "ftp://example.com/i.png", "javascript:alert(1)")) {
            val err = assertFailsWith<ApiException> { svc.fetch(raw) }
            assertEquals(400, err.status.value())
        }
    }

    @Test
    fun refusesPrivateAddressesByDefault() {
        // Default transport + default resolver: lookup refuses the private IP
        // before any connection is attempted (IP literal, no DNS network use).
        val err = assertFailsWith<ApiException> { ImageProxyService().fetch("http://127.0.0.1:9/i.png") }
        assertEquals(502, err.status.value())
    }
}
