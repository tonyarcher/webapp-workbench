package siloapi.interests

import org.springframework.http.HttpStatus
import org.springframework.security.core.context.SecurityContextHolder
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken
import siloapi.web.ApiException
import java.util.UUID

object CurrentUser {
    fun requireId(): UUID = subject()
        ?.let { runCatching { UUID.fromString(it) }.getOrNull() }
        ?: throw unauthorized()

    private fun subject(): String? {
        val auth = SecurityContextHolder.getContext().authentication as? JwtAuthenticationToken ?: return null
        return auth.token.subject?.takeIf { it.isNotBlank() }
    }

    private fun unauthorized(): ApiException = ApiException(HttpStatus.UNAUTHORIZED, "unauthorized")
}
