package timesupapi.push
import nl.martijndwars.webpush.Encoding
import nl.martijndwars.webpush.Notification
import nl.martijndwars.webpush.PushService
import nl.martijndwars.webpush.Subscription
import org.bouncycastle.jce.provider.BouncyCastleProvider
import org.jose4j.lang.JoseException
import org.springframework.stereotype.Service
import timesupapi.platform.log.log
import java.io.IOException
import java.security.GeneralSecurityException
import java.security.Security
import java.util.concurrent.ExecutionException

enum class PushSendResult { SENT, GONE, FAILED }

interface PushSender {
    fun send(subscription: PushSubscriptionEntity, payloadJson: String): PushSendResult
}

private const val STATUS_OK_FIRST = 200
private const val STATUS_OK_LAST = 299
private const val STATUS_GONE = 404
private const val STATUS_EXPIRED = 410

/**
 * Sends through the Web Push protocol (RFC 8291 encryption, RFC 8292 VAPID)
 * via the web-push library. A 404/410 from the push service means the
 * subscription is dead; the dispatcher deletes the row.
 */
@Service
class LibraryPushSender(private val vapid: VapidSettings) : PushSender {
    private val service: PushService? by lazy {
        registerBcProvider()
        if (!vapid.enabled) {
            null
        } else {
            try {
                PushService(vapid.publicKey, vapid.privateKey, vapid.subject)
            } catch (err: GeneralSecurityException) {
                rejected(err)
            } catch (err: IllegalArgumentException) {
                rejected(err)
            }
        }
    }

    override fun send(subscription: PushSubscriptionEntity, payloadJson: String): PushSendResult {
        val svc = service ?: return PushSendResult.FAILED
        return try {
            val keys = Subscription.Keys(subscription.p256dh, subscription.auth)
            val notification = Notification(Subscription(subscription.endpoint, keys), payloadJson)
            when (svc.send(notification, Encoding.AES128GCM).statusLine.statusCode) {
                in STATUS_OK_FIRST..STATUS_OK_LAST -> PushSendResult.SENT
                STATUS_GONE, STATUS_EXPIRED -> PushSendResult.GONE
                else -> PushSendResult.FAILED
            }
        } catch (err: GeneralSecurityException) {
            failed(err)
        } catch (err: IOException) {
            failed(err)
        } catch (err: JoseException) {
            failed(err)
        } catch (err: ExecutionException) {
            failed(err)
        } catch (err: InterruptedException) {
            Thread.currentThread().interrupt()
            failed(err)
        }
    }

    private fun rejected(err: Exception): PushService? {
        log("times-up-api", "warn", "vapid keypair rejected; push disabled", mapOf("err" to err.javaClass.simpleName))
        return null
    }

    private fun registerBcProvider() {
        if (Security.getProvider("BC") == null) Security.addProvider(BouncyCastleProvider())
    }

    private fun failed(err: Exception): PushSendResult {
        log("times-up-api", "warn", "push send failed", mapOf("err" to err.javaClass.simpleName))
        return PushSendResult.FAILED
    }
}
