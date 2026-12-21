package siloapi.stats

import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RequestHeader
import org.springframework.web.bind.annotation.RestController
import siloapi.imports.TokenGuard

private const val TOKEN_HEADER = "X-Silo-Token"

@RestController
class SiloStatsController(
    private val stats: SiloStatsService,
    private val configuredToken: () -> String = { System.getenv("SILO_TOKEN").orEmpty() },
) {
    @GetMapping("/internal/stats")
    fun get(@RequestHeader(value = TOKEN_HEADER, required = false) token: String?): SiloStats {
        TokenGuard.requireAny(token, configuredToken(), System.getenv("SILO_READ_TOKEN").orEmpty())
        return stats.stats()
    }
}
