package timesupapi.fetch

import com.sun.net.httpserver.HttpServer
import org.junit.jupiter.api.Test
import timesupapi.platform.ApiException
import java.net.InetAddress
import java.net.InetSocketAddress
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue

class ImageProxyServiceTest {
    private fun server(status: Int, contentType: String?, body: ByteArray): HttpServer {
        val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
        server.createContext("/") { ex ->
            contentType?.let { ex.responseHeaders.set("Content-Type", it) }
            ex.sendResponseHeaders(status, body.size.toLong())
            ex.responseBody.use { it.write(body) }
            ex.close()
        }
        server.start()
        return server
    }

    private fun localService() = ImageProxyService(
        resolve = { arrayOf(InetAddress.getByName("127.0.0.1")) },
        allowLocal = true,
    )

    @Test
    fun servesImageBytesWithContentType() {
        val body = ByteArray(1024) { it.toByte() }
        val server = server(200, "image/png", body)
        try {
            val image = localService().fetch("http://127.0.0.1:${server.address.port}/p.png")
            assertEquals("image/png", image.contentType)
            assertTrue(image.bytes.contentEquals(body))
        } finally {
            server.stop(0)
        }
    }

    @Test
    fun rejectsNonImageContent() {
        val server = server(200, "text/html", "<p>nope</p>".toByteArray())
        try {
            val err = assertFailsWith<ApiException> {
                localService().fetch("http://127.0.0.1:${server.address.port}/p.html")
            }
            assertEquals(415, err.status.value())
        } finally {
            server.stop(0)
        }
    }

    @Test
    fun mapsUpstreamErrorsToBadGateway() {
        for (status in listOf(404, 500)) {
            val server = server(status, "image/png", ByteArray(0))
            try {
                val err = assertFailsWith<ApiException> {
                    localService().fetch("http://127.0.0.1:${server.address.port}/missing.png")
                }
                assertEquals(502, err.status.value())
            } finally {
                server.stop(0)
            }
        }
    }

    @Test
    fun missingContentTypeIsRejected() {
        val server = server(200, null, ByteArray(16))
        try {
            val err = assertFailsWith<ApiException> {
                localService().fetch("http://127.0.0.1:${server.address.port}/blob")
            }
            assertEquals(415, err.status.value())
        } finally {
            server.stop(0)
        }
    }

    @Test
    fun oversizedBodiesAreRejected() {
        val server = server(200, "image/png", ByteArray(6 * 1024 * 1024))
        try {
            val err = assertFailsWith<ApiException> {
                localService().fetch("http://127.0.0.1:${server.address.port}/huge.png")
            }
            assertEquals(413, err.status.value())
        } finally {
            server.stop(0)
        }
    }

    @Test
    fun rejectsBadUrls() {
        val service = ImageProxyService()
        for (raw in listOf("", "notaurl", "ftp://example.com/i.png", "javascript:alert(1)")) {
            val err = assertFailsWith<ApiException> { service.fetch(raw) }
            assertEquals(400, err.status.value())
        }
    }

    @Test
    fun refusesPrivateAddressesByDefault() {
        val err = assertFailsWith<ApiException> {
            ImageProxyService().fetch("http://127.0.0.1:9/i.png")
        }
        assertEquals(502, err.status.value())
    }
}
