package siloapi.stats

import org.springframework.boot.context.event.ApplicationReadyEvent
import org.springframework.context.event.EventListener
import org.springframework.stereotype.Component

@Component
class SiloStatsStartup(private val stats: SiloStatsService) {
    @EventListener(ApplicationReadyEvent::class)
    fun onReady() {
        runCatching { stats.logSummary("startup") }
            .onFailure { /* startup stats must not block boot */ }
    }
}
