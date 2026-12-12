package timesupapi.webhooks

import org.springframework.http.HttpStatus
import timesupapi.fetch.assertPublicUrl
import timesupapi.platform.ApiException
import java.net.URI

/**
 * Webhook target safety, shared by subscription validation and dispatch.
 * Rejects non-http(s), credentialed, blank-host, and private/loopback
 * targets before any DNS resolution or connection attempt.
 */
object WebhookUrls {
    fun assertSafe(raw: String) {
        var uriError: java.net.URISyntaxException? = null
        val host = try {
            URI(raw).host
        } catch (e: java.net.URISyntaxException) {
            uriError = e
            null
        }
        val hostValue: String = host ?: ""
        if (hostValue.isBlank() || isPrivateOrLocalHost(hostValue)) {
            throw ApiException(HttpStatus.BAD_REQUEST, "webhook url must be a public http(s) address", uriError)
        }
        try {
            assertPublicUrl(raw, allowLocal = false)
        } catch (e: IllegalArgumentException) {
            throw ApiException(HttpStatus.BAD_REQUEST, "webhook url must be a public http(s) address", e)
        }
    }

    private fun isPrivateOrLocalHost(host: String): Boolean {
        val lower = host.lowercase()
        return lower == "localhost" ||
            lower.endsWith(".local") ||
            lower.endsWith(".internal") ||
            timesupapi.platform.isPrivateIp(lower.removeSurrounding("[", "]"))
    }
}
