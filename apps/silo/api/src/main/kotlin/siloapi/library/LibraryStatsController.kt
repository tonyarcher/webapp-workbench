package siloapi.library

import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RequestHeader
import org.springframework.web.bind.annotation.RestController
import siloapi.imports.TokenGuard

private const val TOKEN_HEADER = "X-Silo-Token"

/** Token-guarded read-only library footprint counters; no secrets or payloads. */
@RestController
class LibraryStatsController(
    private val pruner: LibraryPruner,
    private val configuredToken: () -> String = { System.getenv("SILO_TOKEN").orEmpty() },
) {
    @GetMapping("/internal/stats", headers = ["X-Api-Version=1"])
    fun stats(@RequestHeader(value = TOKEN_HEADER, required = false) token: String?): LibraryPruneStats {
        TokenGuard.require(token, configuredToken())
        return pruner.stats()
    }
}
