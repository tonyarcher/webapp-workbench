package timesupapi.mcp

import io.modelcontextprotocol.server.transport.HeaderAccessor
import io.modelcontextprotocol.server.transport.ServerTransportSecurityException
import org.junit.jupiter.api.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

class McpTransportSecurityConfigTest {
    private fun accessor(headers: Map<String, String>) = object : HeaderAccessor {
        override fun getHeader(name: String): List<String> =
            headers.entries.firstOrNull { it.key.equals(name, ignoreCase = true) }
                ?.let { listOf(it.value) }.orEmpty()

        override fun getHeaderNames(): List<String> = headers.keys.toList()
    }

    @Test
    fun publicOriginParsing() {
        assertEquals("https://thinkpad.lan", publicOrigin { "https://thinkpad.lan/" })
        assertEquals("https://thinkpad.lan", publicOrigin { "HTTPS://ThinkPad.LAN:443/" })
        assertEquals("https://example.com:8443", publicOrigin { "https://example.com:8443/path" })
        assertEquals(null, publicOrigin { null })
        assertEquals(null, publicOrigin { "  " })
        assertEquals("thinkpad.lan", originHost("https://thinkpad.lan"))
    }

    @Test
    fun loopbackBrowserOriginPasses() {
        val bean = McpTransportSecurityConfig().serverHttpHeaderValidator()
        bean.validate(accessor(mapOf("Origin" to "http://localhost:3001", "Host" to "localhost:3001")))
    }

    @Test
    fun foreignOriginIsRejected() {
        val bean = McpTransportSecurityConfig().serverHttpHeaderValidator()
        assertFailsWith<ServerTransportSecurityException> {
            bean.validate(accessor(mapOf("Origin" to "https://evil.example", "Host" to "localhost:3001")))
        }
    }

    @Test
    fun configuredPublicOriginPassesGatewayShapedHeaders() {
        val bean = buildValidator(publicOrigin { "https://thinkpad.lan" })
        bean.validate(accessor(mapOf("Origin" to "https://thinkpad.lan", "Host" to "thinkpad.lan")))
        assertFailsWith<ServerTransportSecurityException> {
            bean.validate(accessor(mapOf("Origin" to "https://evil.example", "Host" to "thinkpad.lan")))
        }
    }

    @Test
    fun beanIsDefaultSdkValidator() {
        val bean = McpTransportSecurityConfig().serverHttpHeaderValidator()
        assertEquals("DefaultServerTransportSecurityValidator", bean.javaClass.simpleName)
    }
}
