package userapi.web

import jakarta.servlet.FilterChain
import jakarta.servlet.http.HttpServletRequest
import jakarta.servlet.http.HttpServletResponse
import org.springframework.core.NestedRuntimeException
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken
import org.springframework.security.core.context.SecurityContextHolder
import org.springframework.web.filter.OncePerRequestFilter
import userapi.accounts.AccountServices
import userapi.accounts.StoredSession
import userapi.domain.sha256Hex
import java.util.UUID

/**
 * Authenticates by session cookie, falling back to a Bearer access token.
 *
 * The cookie (wb_session, SameSite=Lax) only rides same-site requests, so
 * cross-origin callers on the asset origin cannot use it. Those apps hold
 * OAuth access tokens instead; verifying one here lets the same routes
 * (profile meta on /me and /me/meta) work cross-origin with an explicit
 * Authorization header, which browsers never attach ambiently.
 */
class SessionAuthFilter(private val accounts: AccountServices) : OncePerRequestFilter() {
    override fun doFilterInternal(request: HttpServletRequest, response: HttpServletResponse, chain: FilterChain) {
        loadSession(request)?.let { session ->
            request.setAttribute(SESSION_ATTR, session)
            SecurityContextHolder.getContext().authentication =
                UsernamePasswordAuthenticationToken(session.userId, null, emptyList())
        }
        chain.doFilter(request, response)
    }

    private fun loadSession(request: HttpServletRequest): StoredSession? =
        loadCookieSession(request) ?: loadBearerSession(request)

    private fun loadCookieSession(request: HttpServletRequest): StoredSession? {
        // A dead database must not turn every cookied request (including /healthz)
        // into a 500: fall through unauthenticated and let each route answer 401/503.
        return try {
            val store = accounts.store ?: return null
            val raw = sessionToken(request) ?: return null
            store.findSession(sha256Hex(raw), accounts.clock.instant())
        } catch (_: NestedRuntimeException) {
            null
        }
    }

    private fun loadBearerSession(request: HttpServletRequest): StoredSession? {
        val header = request.getHeader("Authorization") ?: return null
        if (!header.startsWith("Bearer ")) return null
        return try {
            val claims = accounts.jwtSigner?.verifyAccessToken(header.removePrefix("Bearer "), accounts.clock.instant())
                ?: return null
            val userId = UUID.fromString(claims.subject)
            val user = accounts.store?.findById(userId) ?: return null
            StoredSession(userId, user.username, claims.expiresAt, user.totpEnabled)
        } catch (_: RuntimeException) {
            null
        }
    }
}
