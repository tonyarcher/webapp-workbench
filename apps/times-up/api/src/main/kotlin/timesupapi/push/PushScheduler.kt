package timesupapi.push
import jakarta.annotation.PreDestroy
import org.springframework.dao.DataAccessException
import org.springframework.scheduling.annotation.Scheduled
import org.springframework.stereotype.Component
import timesupapi.jobs.runJob
import timesupapi.platform.log.log
import java.time.Instant

/** Periodic delivery pass over readers with at least one subscription. */
@Component
class PushScheduler(
    private val subscriptions: PushSubscriptionRepo,
    private val dispatcher: PushDispatcher,
    private val recorder: timesupapi.jobs.JobRunRecorder? = null,
) {
    @Volatile private var stopped = false

    @PreDestroy
    fun stop() {
        stopped = true
    }

    @Scheduled(fixedDelayString = "\${PUSH_TICK_MS:300000}")
    fun tick() {
        recorder.runJob("push-dispatch") { tick(Instant.now()) }
    }

    internal fun tick(now: Instant) {
        if (stopped) return
        for (userId in subscriptions.distinctUserIds()) {
            if (stopped) return
            try {
                val summary = dispatcher.dispatch(userId, now)
                if (summary.alertNew > 0 || summary.clusterNew > 0) {
                    log(
                        "times-up-api",
                        "info",
                        "push dispatched",
                        mapOf("alerts" to summary.alertNew.toString(), "clusters" to summary.clusterNew.toString()),
                    )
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
        log("times-up-api", "warn", "push dispatch failed", mapOf("err" to err.javaClass.simpleName))
    }
}
