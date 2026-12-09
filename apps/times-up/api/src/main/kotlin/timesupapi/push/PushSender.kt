package timesupapi.push
import org.springframework.stereotype.Service
import timesupapi.platform.log.log
import java.io.IOException
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.security.GeneralSecurityException
import java.time.Duration

enum class PushSendResult { SENT, GONE, FAILED }

interface PushSender {
    fun send(subscription: PushSubscriptionEntity, payloadJson: String): PushSendResult
}

private const val STATUS_OK_FIRST = 200
private const val STATUS_OK_LAST = 299
private const val STATUS_GONE = 404
private const val STATUS_EXPIRED = 410
private const val TTL_SECONDS = 86_400L
private const val TIMEOUT_SECONDS = 10L

/**
 * Sends RFC 8291 aes128gcm payloads with RFC 8292 VAPID auth over JDK HTTP.
 * (The web-push library derives keys with the legacy draft label and its
 * messages are dropped by browsers; see PushCrypto.) A 404/410 from the
 * push service means the subscription is dead; the dispatcher deletes it.
 */
@Service
class HttpWebPushSender(
    private val vapid: VapidSettings,
    private val client: HttpClient = HttpClient.newBuilder()
        .connectTimeout(Duration.ofSeconds(TIMEOUT_SECONDS))
        .build(),
) : PushSender {

    override fun send(subscription: PushSubscriptionEntity, payloadJson: String): PushSendResult {
        if (!vapid.enabled) return PushSendResult.FAILED
        return try {
            val body = PushCrypto.encrypt(
                payloadJson.toByteArray(),
                decodeBase64Url(subscription.p256dh),
                decodeBase64Url(subscription.auth),
            )
            val request = buildRequest(subscription, body)
            val status = client.send(request, HttpResponse.BodyHandlers.discarding()).statusCode()
            resultForStatus(status)
        } catch (err: GeneralSecurityException) {
            failed(err)
        } catch (err: IOException) {
            failed(err)
        } catch (err: IllegalArgumentException) {
            failed(err)
        } catch (err: InterruptedException) {
            Thread.currentThread().interrupt()
            failed(err)
        }
    }

    private fun buildRequest(subscription: PushSubscriptionEntity, body: ByteArray): HttpRequest =
        HttpRequest.newBuilder(URI.create(subscription.endpoint))
            .timeout(Duration.ofSeconds(TIMEOUT_SECONDS))
            .header("Authorization", VapidJwt.authorizationHeader(subscription.endpoint, vapid))
            .header("Crypto-Key", "p256ecdsa=" + vapid.publicKey)
            .header("Content-Encoding", "aes128gcm")
            .header("TTL", TTL_SECONDS.toString())
            .header("Urgency", "high")
            .POST(HttpRequest.BodyPublishers.ofByteArray(body))
            .build()

    private fun resultForStatus(status: Int): PushSendResult = when (status) {
        in STATUS_OK_FIRST..STATUS_OK_LAST -> PushSendResult.SENT

        STATUS_GONE, STATUS_EXPIRED -> PushSendResult.GONE

        else -> {
            log("times-up-api", "warn", "push endpoint answered", mapOf("status" to status.toString()))
            PushSendResult.FAILED
        }
    }

    private fun failed(err: Exception): PushSendResult {
        log("times-up-api", "warn", "push send failed", mapOf("err" to err.javaClass.simpleName))
        return PushSendResult.FAILED
    }
}
