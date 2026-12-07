package timesupapi.mcp

import jakarta.servlet.FilterChain
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.mockito.kotlin.mock
import org.mockito.kotlin.verify
import org.mockito.kotlin.verifyNoInteractions
import org.springframework.mock.web.MockHttpServletRequest
import org.springframework.mock.web.MockHttpServletResponse

/** /mcp-spring answers 404 without X-Api-Version, like /mcp (issue #285). */
class McpVersionFilterTest {
    private val filter = McpVersionFilter()
    private val chain: FilterChain = mock()

    private fun request(path: String, version: String?): MockHttpServletRequest {
        val req = MockHttpServletRequest("POST", path)
        if (version != null) req.addHeader("X-Api-Version", version)
        return req
    }

    @Test
    fun missingVersionIsNotFound() {
        val res = MockHttpServletResponse()
        filter.doFilter(request("$MCP_SPRING_PATH", null), res, chain)
        assertEquals(404, res.status)
        assertTrue(res.contentAsString.contains("not found"))
        verifyNoInteractions(chain)
    }

    @Test
    fun wrongVersionIsNotFound() {
        val res = MockHttpServletResponse()
        filter.doFilter(request("$MCP_SPRING_PATH", "2"), res, chain)
        assertEquals(404, res.status)
        verifyNoInteractions(chain)
    }

    @Test
    fun versionedRequestPassesThrough() {
        val req = request("$MCP_SPRING_PATH", "1")
        val res = MockHttpServletResponse()
        filter.doFilter(req, res, chain)
        verify(chain).doFilter(req, res)
    }

    @Test
    fun otherPathsPassThrough() {
        val req = request("/healthz", null)
        val res = MockHttpServletResponse()
        filter.doFilter(req, res, chain)
        verify(chain).doFilter(req, res)
    }
}
