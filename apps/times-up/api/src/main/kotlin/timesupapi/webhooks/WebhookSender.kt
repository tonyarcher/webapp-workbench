package timesupapi.webhooks

import org.springframework.stereotype.Service
import timesupapi.fetch.PublicDnsResolver
import timesupapi.fetch.sendPinnedPost

private const val REQUEST_TIMEOUT_MS: Long = 10_000
private const val RESPONSE_MAX_BYTES: Int = 65_536

/**
 * Pinned-DNS HTTP sender for webhook delivery. The connect goes to a
 * resolver-validated address (sendPinnedPost), so delivery cannot be
 * rebound to a private address between validation and connect. Redirects
 * are never followed (the pinned exchange does not chase Location).
 */
@Service
class WebhookSender(private val resolver: PublicDnsResolver = PublicDnsResolver(allowLocal = false)) {
    fun post(url: String, body: String, signature: String, eventId: String): Int {
        val headers = mapOf(
            "X-TimesUp-Signature" to signature,
            "X-TimesUp-Event-Id" to eventId,
        )
        val response =
            sendPinnedPost(
                url,
                resolver,
                REQUEST_TIMEOUT_MS,
                headers,
                body.toByteArray(Charsets.UTF_8),
                RESPONSE_MAX_BYTES,
            )
        return response.status
    }
}
