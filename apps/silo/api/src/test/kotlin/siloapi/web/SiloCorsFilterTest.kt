package siloapi.web

import org.mockito.kotlin.mock
import org.mockito.kotlin.whenever
import org.springframework.core.env.Environment
import org.springframework.mock.web.MockFilterChain
import org.springframework.mock.web.MockHttpServletRequest
import org.springframework.mock.web.MockHttpServletResponse
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class SiloCorsFilterTest {
    private fun filter(property: String?): SiloCorsFilter {
        val env: Environment = mock()
        whenever(env.getProperty("CORS_ALLOWED_ORIGINS")).thenReturn(property)
        return SiloCorsFilter(env)
    }

    private fun request(method: String, origin: String?, host: String?): MockHttpServletRequest {
        val req = MockHttpServletRequest()
        req.method = method
        if (origin != null) req.addHeader("Origin", origin)
        if (host != null) req.addHeader("Host", host)
        return req
    }

    @Test
    fun parsesAllowedOrigins() {
        assertEquals(emptyList<String>(), parseAllowedOrigins(null))
        assertEquals(emptyList<String>(), parseAllowedOrigins("  "))
        assertEquals(
            listOf("https://a.example", "https://b.example"),
            parseAllowedOrigins("https://a.example, https://b.example"),
        )
    }

    @Test
    fun sameHostIpv6Preflight() {
        val req = request("OPTIONS", "https://[::1]:8080/path", "[::1]:8080")
        val resp = MockHttpServletResponse()
        val chain = MockFilterChain()
        filter(" https://other.example ").doFilter(req, resp, chain)
        assertEquals(200, resp.status)
        assertNull(chain.request)
        assertEquals("https://[::1]:8080/path", resp.getHeader("Access-Control-Allow-Origin"))
    }

    @Test
    fun sameHostWithPortAndTrailingDot() {
        val req = request("GET", "https://Example.COM:8443/page", "example.com.")
        val resp = MockHttpServletResponse()
        val chain = MockFilterChain()
        filter(null).doFilter(req, resp, chain)
        assertEquals("https://Example.COM:8443/page", resp.getHeader("Access-Control-Allow-Origin"))
        kotlin.test.assertNotNull(chain.request)
        assertEquals("GET, POST, OPTIONS", resp.getHeader("Access-Control-Allow-Methods"))
    }

    @Test
    fun allowlistedOriginGetsCorsHeaders() {
        val req = request("GET", "https://other.example", "silo.example")
        val resp = MockHttpServletResponse()
        filter("https://other.example").doFilter(req, resp, MockFilterChain())
        assertEquals("https://other.example", resp.getHeader("Access-Control-Allow-Origin"))
    }

    @Test
    fun disallowedAndMissingOriginFallThrough() {
        val resp = MockHttpServletResponse()
        filter(null).doFilter(request("GET", "https://evil.example", "silo.example"), resp, MockFilterChain())
        assertNull(resp.getHeader("Access-Control-Allow-Origin"))
        val resp2 = MockHttpServletResponse()
        filter(null).doFilter(request("OPTIONS", "https://evil.example", "silo.example"), resp2, MockFilterChain())
        assertNull(resp2.getHeader("Access-Control-Allow-Origin"))
        val resp3 = MockHttpServletResponse()
        filter(null).doFilter(request("GET", null, null), resp3, MockFilterChain())
        assertNull(resp3.getHeader("Vary"))
    }
}
