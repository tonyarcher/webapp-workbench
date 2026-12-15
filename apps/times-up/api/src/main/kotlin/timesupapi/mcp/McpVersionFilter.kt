package timesupapi.mcp

import jakarta.servlet.FilterChain
import jakarta.servlet.http.HttpServletRequest
import jakarta.servlet.http.HttpServletResponse
import org.springframework.stereotype.Component
import org.springframework.web.filter.OncePerRequestFilter

internal const val MCP_PATH = "/mcp"
private const val API_VERSION_HEADER = "X-Api-Version"
private const val API_VERSION = "1"

/**
 * Version gate for the MCP transport. The framework serves /mcp outside
 * Spring MVC handler mappings, so a per-mapping `headers` gate cannot apply
 * there. Without the header the request answers 404 `{"error":"not found"}`,
 * matching the API-wide version contract.
 */
@Component
class McpVersionFilter : OncePerRequestFilter() {
    override fun shouldNotFilter(request: HttpServletRequest): Boolean = !request.requestURI.startsWith(MCP_PATH)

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
