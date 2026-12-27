package eightballapi.web

import org.springframework.beans.factory.annotation.Value
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RestController

data class CapabilitiesBody(val service: String, val version: String, val features: List<String>)

/**
 * The bolt-on negotiation endpoint (S7): the client probes this like B1
 * probes instances, then enables companion features only when listed here.
 * Public on purpose: discovery happens before sign-in, and the body carries
 * no user data. The wire-ranking feature appears only when a TypeSafe key
 * is configured server-side.
 */
@RestController
class CapabilitiesController(
    @Value("\${typesafe.api-key:}") private val typesafeApiKey: String,
    @Value("\${silo.base-url:}") private val siloBaseUrl: String,
    @Value("\${silo.token:}") private val siloToken: String,
) {
    @GetMapping("/capabilities")
    fun capabilities(): CapabilitiesBody {
        val features = mutableListOf("settings-sync", "wire-signals")
        if (typesafeApiKey.isNotBlank()) features.add("wire-ranking")
        if (siloBaseUrl.isNotBlank() && siloToken.isNotBlank()) features.add("silo-feedback")
        return CapabilitiesBody(SERVICE_NAME, VERSION, features)
    }

    companion object {
        const val SERVICE_NAME = "eightball-api"
        const val VERSION = "0.1.0"
    }
}
