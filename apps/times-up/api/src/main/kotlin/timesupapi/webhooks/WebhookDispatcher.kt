package timesupapi.webhooks

import com.fasterxml.jackson.databind.ObjectMapper
import org.springframework.http.HttpStatus
import org.springframework.stereotype.Service
import timesupapi.fetch.assertPublicUrl
import timesupapi.platform.ApiException
import java.net.URI
import java.time.Instant
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

private const val MAX_ATTEMPTS: Int = 4
private const val SUCCESS_MIN: Int = 200
private const val SUCCESS_MAX: Int = 299
private const val BACKOFF_MULTIPLIER: Long = 4
private const val RETRY_BASE_SECONDS: Long = 30

data class DispatchResult(
    val attempts: Int,
    val delivered: Boolean,
    val statusCode: Int?,
    val lastError: String? = null,
)

/**
 * G3 webhook delivery: one HMAC-signed attempt per dispatch. Retries are
 * owned by WebhookRetryScheduler via nextRetryAt backoff (30s, 2m, 8m),
 * never by sleeping inline — board writes must not block on a slow hook.
 * Private/loopback targets are rejected before any send.
 */
@Service
class WebhookDispatcher(private val sender: WebhookSender, private val mapper: ObjectMapper = ObjectMapper()) {
    fun dispatch(hook: WebhookEntity, event: String, payloadJson: String, now: Instant): DispatchResult {
        assertSafeUrl(hook.url)
        val body = envelope(event, payloadJson)
        val signature = hmacHex(hook.secret, body)
        val status = try {
            sender.post(hook.url, body, signature, hook.id?.toString() ?: event)
        } catch (e: java.io.IOException) {
            return DispatchResult(1, false, 0, e.javaClass.simpleName)
        }
        val delivered = status in SUCCESS_MIN..SUCCESS_MAX
        return DispatchResult(1, delivered, status)
    }

    fun nextRetryAt(now: Instant, attempts: Int): Instant? =
        if (attempts >= MAX_ATTEMPTS) null else now.plusSeconds(backoffSeconds(attempts))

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

    private fun assertSafeUrl(raw: String) = WebhookUrls.assertSafe(raw)

    private fun hmacHex(secret: String, body: String): String {
        val mac = Mac.getInstance("HmacSHA256")
        mac.init(SecretKeySpec(secret.toByteArray(Charsets.UTF_8), "HmacSHA256"))
        return mac.doFinal(body.toByteArray(Charsets.UTF_8)).joinToString("") { "%02x".format(it) }
    }
}
