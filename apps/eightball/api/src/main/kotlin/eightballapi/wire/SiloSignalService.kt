package eightballapi.wire

import org.springframework.beans.factory.annotation.Value
import org.springframework.stereotype.Component
import org.springframework.stereotype.Service
import tools.jackson.databind.json.JsonMapper
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.time.Duration
import java.util.UUID

/** HTTP seam for Silo's internal feedback endpoint, injected so tests never touch the network. */
fun interface SiloTransport {
    fun put(url: String, token: String, jsonBody: String): String
}

@Component
class HttpSiloTransport : SiloTransport {
    private val client = HttpClient.newHttpClient()

    override fun put(url: String, token: String, jsonBody: String): String {
        val request = HttpRequest.newBuilder(URI.create(url))
            .timeout(Duration.ofSeconds(HTTP_TIMEOUT_SEC))
            .header("X-Silo-Token", token)
            .header("Content-Type", "application/json")
            .PUT(HttpRequest.BodyPublishers.ofString(jsonBody))
            .build()
        val response = client.send(request, HttpResponse.BodyHandlers.ofString())
        if (response.statusCode() !in 200..299) {
            throw IllegalStateException("Silo answered ${response.statusCode()}")
        }
        return response.body()
    }

    private companion object {
        const val HTTP_TIMEOUT_SEC = 20L
    }
}

data class WireSignal(val kind: String, val key: String, val action: String)

/**
 * Forwards bounded cursor/keyword interest signals to Silo's token-guarded
 * internal feedback endpoint. Silo owns interest signals; the browser never
 * sees the service token.
 */
@Service
class SiloSignalService(
    private val transport: SiloTransport,
    @Value("\${silo.base-url:}") private val baseUrl: String,
    @Value("\${silo.token:}") private val token: String,
) {
    private val mapper = JsonMapper.builder().findAndAddModules().build()

    val enabled: Boolean
        get() = baseUrl.isNotBlank() && token.isNotBlank()

    fun send(userId: UUID, signals: List<WireSignal>) {
        if (!enabled || signals.isEmpty()) return
        val url = baseUrl.trimEnd('/') + "/internal/users/$userId/interest-feedback"
        for (signal in signals) {
            val body = mapper.writeValueAsString(
                mapOf("kind" to signal.kind, "key" to signal.key, "action" to signal.action),
            )
            transport.put(url, token, body)
        }
    }
}
