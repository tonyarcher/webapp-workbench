package eightballapi.web

import com.sun.net.httpserver.HttpServer
import org.junit.jupiter.api.Test
import org.springframework.boot.health.contributor.Status
import java.net.InetSocketAddress
import kotlin.test.assertEquals

class JwksHealthIndicatorTest {
    private fun server(status: Int): HttpServer {
        val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
        server.createContext("/") { exchange ->
            try {
                val bytes = "{}".toByteArray()
                exchange.sendResponseHeaders(status, bytes.size.toLong())
                exchange.responseBody.use { it.write(bytes) }
            } finally {
                exchange.close()
            }
        }
        server.start()
        return server
    }

    @Test
    fun reachableJwksIsUp() {
        val server = server(200)
        try {
            val health = JwksHealthIndicator("http://127.0.0.1:${server.address.port}/jwks").health()
            assertEquals(Status.UP, health.status)
        } finally {
            server.stop(0)
        }
    }

    @Test
    fun failingJwksIsDown() {
        val server = server(500)
        try {
            val health = JwksHealthIndicator("http://127.0.0.1:${server.address.port}/jwks").health()
            assertEquals(Status.DOWN, health.status)
        } finally {
            server.stop(0)
        }
    }

    @Test
    fun refusedConnectionIsDown() {
        val health = JwksHealthIndicator("http://127.0.0.1:1/jwks").health()
        assertEquals(Status.DOWN, health.status)
    }

    @Test
    fun malformedUriIsDown() {
        val health = JwksHealthIndicator("://bad").health()
        assertEquals(Status.DOWN, health.status)
    }
}
