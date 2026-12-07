package timesupapi.mcp

import jakarta.servlet.FilterChain
import jakarta.servlet.http.HttpServletRequest
import jakarta.servlet.http.HttpServletResponse
import org.springframework.stereotype.Component
import org.springframework.web.filter.OncePerRequestFilter

internal const val MCP_SPRING_PATH = "/mcp-spring"
private const val API_VERSION_HEADER = "X-Api-Version"
private const val API_VERSION = "1"

/**
 * Version gate for the Spring AI MODERN transport (issue #285). The
 * framework serves /mcp-spring outside Spring MVC handler mappings, so the
 * per-mapping `headers = ["X-Api-Version=1"]` gate the hand-rolled POST /mcp
 * relies on cannot apply there. Without the header the request answers 404
 * `{"error":"not found"}`, exactly like a missing version on /mcp.
 */
@Component
class McpVersionFilter : OncePerRequestFilter() {
    override fun shouldNotFilter(request: HttpServletRequest): Boolean = !request.requestURI.startsWith(MCP_SPRING_PATH)

    override fun doFilterInternal(request: HttpServletRequest, response: HttpServletResponse, chain: FilterChain) {
        if (request.getHeader(API_VERSION_HEADER) != API_VERSION) {
            response.status = HttpServletResponse.SC_NOT_FOUND
            response.contentType = "application/json"
            response.writer.write("""{"error":"not found"}""")
            return
        }
        chain.doFilter(request, response)
    }
}
