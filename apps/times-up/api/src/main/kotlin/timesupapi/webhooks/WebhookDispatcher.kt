package timesupapi.webhooks

import com.fasterxml.jackson.databind.ObjectMapper
import org.springframework.http.HttpStatus
import org.springframework.stereotype.Service
import timesupapi.fetch.assertPublicUrl
import timesupapi.platform.ApiException
import java.net.URI
import java.time.Duration
import java.time.Instant
import java.util.UUID
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

private const val MAX_ATTEMPTS: Int = 4
private const val SUCCESS_MIN: Int = 200
private const val SUCCESS_MAX: Int = 299
private const val BACKOFF_MULTIPLIER: Long = 4
private const val MILLIS_PER_SECOND: Long = 1000
private const val RETRY_BASE_SECONDS: Long = 30

data class DispatchResult(
    val attempts: Int,
    val delivered: Boolean,
    val statusCode: Int?,
    val lastError: String? = null,
)

/**
 * G3 webhook delivery: HMAC-signed POSTs with bounded exponential backoff
 * (30s, 2m, 8m, then stop). Private/loopback targets are rejected before
 * any send. Failures are recorded on the delivery row for retry by the
 * scheduler and for the per-webhook delivery log.
 */
@Service
class WebhookDispatcher(
    private val sender: WebhookSender,
    private val mapper: ObjectMapper = ObjectMapper(),
    private val sleeper: (Long) -> Unit = { seconds -> Thread.sleep(seconds * MILLIS_PER_SECOND) },
) {
    fun dispatch(hook: WebhookEntity, event: String, payloadJson: String, now: Instant): DispatchResult {
        assertSafeUrl(hook.url)
        val body = envelope(event, payloadJson)
        val signature = hmacHex(hook.secret, body)
        var attempt = 0
        var status: Int? = null
        var lastError: String? = null
        while (attempt < MAX_ATTEMPTS) {
            attempt += 1
            status = try {
                sender.post(hook.url, body, signature, hook.id?.toString() ?: event)
            } catch (e: java.io.IOException) {
                lastError = e.javaClass.simpleName
                0
            }
            if (status in SUCCESS_MIN..SUCCESS_MAX) return DispatchResult(attempt, true, status)
            if (attempt < MAX_ATTEMPTS) sleeper(backoffSeconds(attempt))
        }
        return DispatchResult(attempt, false, status, lastError)
    }

    fun nextRetryAt(now: Instant, attempts: Int): Instant? =
        if (attempts >= MAX_ATTEMPTS) null else now.plusSeconds(backoffSeconds(attempts + 1))

    private fun backoffSeconds(attempt: Int): Long {
        var seconds = RETRY_BASE_SECONDS
        repeat(attempt - 1) { seconds *= BACKOFF_MULTIPLIER }
        return seconds
    }

    private fun envelope(event: String, payloadJson: String): String {
        val node = try {
            mapper.readTree(payloadJson)
        } catch (e: com.fasterxml.jackson.core.JsonProcessingException) {
            return payloadJson + " /* envelope skipped: " + e.javaClass.simpleName + " */"
        }
        val env = mapper.createObjectNode()
        env.put("event", event)
        env.put("occurredAt", Instant.now().toString())
        env.set<com.fasterxml.jackson.databind.JsonNode>("data", node)
        return mapper.writeValueAsString(env)
    }

    private fun assertSafeUrl(raw: String) {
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

    private fun hmacHex(secret: String, body: String): String {
        val mac = Mac.getInstance("HmacSHA256")
        mac.init(SecretKeySpec(secret.toByteArray(Charsets.UTF_8), "HmacSHA256"))
        return mac.doFinal(body.toByteArray(Charsets.UTF_8)).joinToString("") { "%02x".format(it) }
    }
}
