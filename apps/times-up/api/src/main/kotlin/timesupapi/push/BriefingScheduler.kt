package timesupapi.push

import jakarta.annotation.PreDestroy
import org.springframework.dao.DataAccessException
import org.springframework.scheduling.annotation.Scheduled
import org.springframework.stereotype.Component
import timesupapi.platform.log.log
import java.time.Instant

/** Per-minute scheduled-briefing pass over readers with push subscriptions. */
@Component
class BriefingScheduler(private val subscriptions: PushSubscriptionRepo, private val dispatcher: BriefingDispatcher) {
    @Volatile private var stopped = false

    @PreDestroy
    fun stop() {
        stopped = true
    }

    @Scheduled(fixedDelayString = "\${BRIEFING_TICK_MS:60000}")
    fun tick() = tick(Instant.now())

    internal fun tick(now: Instant) {
        if (stopped) return
        for (userId in subscriptions.distinctUserIds()) {
            if (stopped) return
            try {
                val summary = dispatcher.dispatch(userId, now)
                if (summary.sent > 0) {
                    log("times-up-api", "info", "briefing dispatched", mapOf("sent" to summary.sent.toString()))
                }
            } catch (err: DataAccessException) {
                failed(err)
            } catch (err: IllegalStateException) {
                failed(err)
            } catch (err: IllegalArgumentException) {
                failed(err)
            }
        }
    }

    private fun failed(err: RuntimeException) {
        log("times-up-api", "warn", "briefing dispatch failed", mapOf("err" to err.javaClass.simpleName))
    }
}
