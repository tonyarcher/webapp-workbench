package siloapi.imports

import org.springframework.http.HttpStatus
import siloapi.web.ApiException

/** Import writes are token-guarded; a blank configured token disables writes. */
object TokenGuard {
    fun require(token: String?, configured: String) {
        if (configured.isBlank()) {
            throw ApiException(HttpStatus.SERVICE_UNAVAILABLE, "silo token not configured")
        }
        if (token.isNullOrBlank() || token != configured) {
            throw ApiException(HttpStatus.UNAUTHORIZED, "unauthorized")
        }
    }
}
