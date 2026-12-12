package eightballapi.web

import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RestController

data class CapabilitiesBody(val service: String, val version: String, val features: List<String>)

/**
 * The bolt-on negotiation endpoint (S7): the client probes this like B1
 * probes instances, then enables companion features only when listed here.
 * Public on purpose: discovery happens before sign-in, and the body carries
 * no user data.
 */
@RestController
class CapabilitiesController {
    @GetMapping("/capabilities")
    fun capabilities(): CapabilitiesBody = CapabilitiesBody(SERVICE_NAME, VERSION, FEATURES)

    companion object {
        const val SERVICE_NAME = "eightball-api"
        const val VERSION = "0.1.0"
        val FEATURES: List<String> = listOf("settings-sync")
    }
}
