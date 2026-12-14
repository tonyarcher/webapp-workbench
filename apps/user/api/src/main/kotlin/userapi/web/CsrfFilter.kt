package userapi.web

import com.fasterxml.jackson.databind.ObjectMapper
import jakarta.servlet.FilterChain
import jakarta.servlet.http.HttpServletRequest
import jakarta.servlet.http.HttpServletResponse
import org.springframework.http.HttpStatus
import org.springframework.http.MediaType
import org.springframework.web.filter.OncePerRequestFilter
import userapi.domain.tokenEquals

class CsrfFilter(private val mapper: ObjectMapper) : OncePerRequestFilter() {
    override fun doFilterInternal(request: HttpServletRequest, response: HttpServletResponse, chain: FilterChain) {
        if (needsCsrf(request) && !csrfOk(request)) {
            rejectCsrf(response)
            return
        }
        chain.doFilter(request, response)
    }

    /**
     * POSTs always need the pair. Other mutating methods need it under /admin/
     * only: the MCP client routes (DELETE/PATCH) predate this rule and their
     * browser caller sends the token on POST alone, so widening further waits
     * on that client. The admin surface is new and its caller already sends
     * the header on every mutation.
     */
    private fun needsCsrf(request: HttpServletRequest): Boolean {
        if (request.requestURI == "/oauth/token") return false
        // Bearer-authenticated requests carry no ambient credential for a
        // cross-site form to ride, so the cookie/header pair is not needed.
        if (request.getHeader("Authorization")?.startsWith("Bearer ") == true) return false
        if (request.method == "POST") return true
        val mutating = request.method == "DELETE" || request.method == "PUT" || request.method == "PATCH"
        return mutating && request.requestURI.startsWith("/admin/")
    }

    private fun csrfOk(request: HttpServletRequest): Boolean {
        val cookie = request.cookieValue(CSRF_COOKIE).orEmpty()
        val header = request.getHeader(CSRF_HEADER).orEmpty()
        return cookie.isNotBlank() && header.isNotBlank() && tokenEquals(cookie, header)
    }

    private fun rejectCsrf(response: HttpServletResponse) {
        response.status = HttpStatus.FORBIDDEN.value()
        response.contentType = MediaType.APPLICATION_JSON_VALUE
        response.writer.write(mapper.writeValueAsString(ErrBody(ErrDetail("csrf", "csrf token mismatch"))))
    }
}
