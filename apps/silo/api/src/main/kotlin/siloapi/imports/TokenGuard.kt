package siloapi.imports

import org.springframework.http.HttpStatus
import siloapi.web.ApiException

/** Import/internal writes are token-guarded; a blank configured token disables access. */
object TokenGuard {
    fun require(token: String?, configured: String) {
        val allowed = parse(configured)
        if (allowed.isEmpty()) {
            throw ApiException(HttpStatus.SERVICE_UNAVAILABLE, "silo token not configured")
        }
        if (token.isNullOrBlank() || token !in allowed) {
            throw ApiException(HttpStatus.UNAUTHORIZED, "unauthorized")
        }
    }

    fun requireAny(token: String?, vararg configured: String) {
        val allowed = configured.flatMap { parse(it) }.toSet()
        if (allowed.isEmpty()) {
            throw ApiException(HttpStatus.SERVICE_UNAVAILABLE, "silo token not configured")
        }
        if (token.isNullOrBlank() || token !in allowed) {
            throw ApiException(HttpStatus.UNAUTHORIZED, "unauthorized")
        }
    }

    private fun parse(value: String): List<String> = value.split(',').map { it.trim() }.filter { it.isNotEmpty() }
}
