package siloapi.web

import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RestController

data class SiloCapabilities(
    val service: String = "silo",
    val apiVersions: List<Int> = listOf(1),
    val features: List<String> = listOf(
        "picks",
        "interest-context",
        "interest-aggregate",
        "feedback",
        "stats",
    ),
)

@RestController
class CapabilitiesController {
    @GetMapping("/capabilities")
    fun get(): SiloCapabilities = SiloCapabilities()
}
