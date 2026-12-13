package siloapi.web

import jakarta.servlet.FilterChain
import jakarta.servlet.http.HttpServletRequest
import jakarta.servlet.http.HttpServletResponse
import org.springframework.core.env.Environment
import org.springframework.http.HttpHeaders
import org.springframework.stereotype.Component
import org.springframework.web.filter.OncePerRequestFilter

/** How long a browser may cache a preflight response, in seconds. */
private const val CORS_MAX_AGE_SECONDS: Long = 3600

/**
 * Allowed origins from a comma/whitespace-separated value. Empty/null means
 * same-origin only (the asset-origin clients must be named explicitly).
 */
internal fun parseAllowedOrigins(raw: String?): List<String> =
    raw.orEmpty().split(',', ' ', '\t', '\n').map { it.trim() }.filter { it.isNotEmpty() }

/** True when the Origin host matches the request Host: same-origin behind any proxy. */
internal fun isSameHost(request: HttpServletRequest): Boolean {
    val origin = request.getHeader(HttpHeaders.ORIGIN) ?: return false
    val host = request.getHeader(HttpHeaders.HOST) ?: return false
    return hostOf(origin).equals(hostOf(host), ignoreCase = true)
}

private fun hostOf(value: String): String {
    val authority = value.substringAfter("://", value).substringBefore("/")
    val host = if (authority.startsWith("[")) authority.substringBefore("]") + "]" else authority.substringBefore(":")
    return host.trim().trimEnd('.').lowercase()
}

/**
 * CORS without Spring Security (Silo carries no security dependency): echoes
 * the Origin back only when same-host or explicitly allowlisted via
 * CORS_ALLOWED_ORIGINS — the same contract eightball-api serves. Silo reads
 * are unauthenticated, so no credentials mode is granted.
 */
@Component
class SiloCorsFilter(private val env: Environment) : OncePerRequestFilter() {
    private fun allowedOriginOf(request: HttpServletRequest): String? {
        val origin = request.getHeader(HttpHeaders.ORIGIN) ?: return null
        val allowlisted = parseAllowedOrigins(env.getProperty("CORS_ALLOWED_ORIGINS")).contains(origin)
        return if (isSameHost(request) || allowlisted) origin else null
    }

    override fun doFilterInternal(
        request: HttpServletRequest,
        response: HttpServletResponse,
        filterChain: FilterChain,
    ) {
        if (request.getHeader(HttpHeaders.ORIGIN) != null) {
            response.setHeader(HttpHeaders.VARY, HttpHeaders.ORIGIN)
        }
        val allowedOrigin = allowedOriginOf(request)
        if (allowedOrigin != null) {
            response.setHeader(HttpHeaders.ACCESS_CONTROL_ALLOW_ORIGIN, allowedOrigin)
            response.setHeader(HttpHeaders.VARY, HttpHeaders.ORIGIN)
            response.setHeader(HttpHeaders.ACCESS_CONTROL_ALLOW_METHODS, "GET, POST, OPTIONS")
            response.setHeader(
                HttpHeaders.ACCESS_CONTROL_ALLOW_HEADERS,
                "Authorization, Content-Type, X-Api-Version, X-Request-ID",
            )
            response.setHeader(HttpHeaders.ACCESS_CONTROL_MAX_AGE, CORS_MAX_AGE_SECONDS.toString())
        }
        if (request.method == "OPTIONS" && allowedOrigin != null) {
            response.status = HttpServletResponse.SC_OK
            return
        }
        filterChain.doFilter(request, response)
    }
}
