package timesupapi.readingpage

import org.springframework.scheduling.annotation.Scheduled
import org.springframework.stereotype.Component
import timesupapi.jobs.runJob
import java.time.Instant

/** Hourly tick: rebuilds due weekly picks pages and advances their slots.
 *  A restart only delays a rebuild to the next tick; slots persist in DB. */
@Component
class WeeklyPicksScheduler(
    private val service: WeeklyPicksService,
    private val recorder: timesupapi.jobs.JobRunRecorder? = null,
) {
    @Scheduled(fixedDelayString = "\${WEEKLY_PICKS_TICK_MS:3600000}")
    fun tick() {
        recorder.runJob("weekly-picks") { service.rebuildDue(Instant.now()) }
    }
}
