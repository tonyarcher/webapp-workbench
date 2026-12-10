package timesupapi.readingpage

import org.springframework.scheduling.annotation.Scheduled
import org.springframework.stereotype.Component
import java.time.Instant

/** Hourly tick: rebuilds due weekly picks pages and advances their slots.
 *  A restart only delays a rebuild to the next tick; slots persist in DB. */
@Component
class WeeklyPicksScheduler(private val service: WeeklyPicksService) {
    @Scheduled(fixedDelayString = "\${WEEKLY_PICKS_TICK_MS:3600000}")
    fun tick() {
        service.rebuildDue(Instant.now())
    }
}
