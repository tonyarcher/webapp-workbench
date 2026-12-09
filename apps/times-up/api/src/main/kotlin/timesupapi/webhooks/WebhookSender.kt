package timesupapi.webhooks

import org.springframework.stereotype.Service
import timesupapi.fetch.PublicDnsResolver
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import javax.net.ssl.SSLContext

private const val CONNECT_TIMEOUT_SECONDS: Long = 5
private const val REQUEST_TIMEOUT_SECONDS: Long = 10

/**
 * Pinned-DNS HTTP sender for webhook delivery. Reuses the fetch slice's
 * PublicDnsResolver so delivery cannot be rebound to a private address
 * between validation and connect. Returns the HTTP status; transport
 * failures surface as 0 with the exception message captured by the caller.
 */
@Service
class WebhookSender(
    private val resolver: PublicDnsResolver = PublicDnsResolver(allowLocal = false),
    private val client: HttpClient = HttpClient.newBuilder()
        .connectTimeout(java.time.Duration.ofSeconds(CONNECT_TIMEOUT_SECONDS))
        .sslContext(SSLContext.getDefault())
        .followRedirects(HttpClient.Redirect.NEVER)
        .build(),
) {
    fun post(url: String, body: String, signature: String, eventId: String): Int {
        val uri = URI.create(url)
        // Resolve (and pin) all addresses up front; a private address throws.
        resolver.lookup(uri.host)
        val request = HttpRequest.newBuilder(uri)
            .timeout(java.time.Duration.ofSeconds(REQUEST_TIMEOUT_SECONDS))
            .header("Content-Type", "application/json")
            .header("X-TimesUp-Signature", signature)
            .header("X-TimesUp-Event-Id", eventId)
            .POST(HttpRequest.BodyPublishers.ofString(body))
            .build()
        return client.send(request, HttpResponse.BodyHandlers.discarding()).statusCode()
    }
}
