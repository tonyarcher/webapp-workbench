package timesupapi.webhooks

import jakarta.annotation.PreDestroy
import org.springframework.dao.DataAccessException
import org.springframework.scheduling.annotation.Scheduled
import org.springframework.stereotype.Component
import timesupapi.platform.log.log
import java.time.Instant

/** Periodic retry pass over due webhook deliveries (backoff owned by the dispatcher). */
@Component
class WebhookRetryScheduler(private val service: WebhookFiringService) {
    @Volatile private var stopped = false

    @PreDestroy
    fun stop() {
        stopped = true
    }

    @Scheduled(fixedDelayString = "\${WEBHOOK_RETRY_TICK_MS:60000}")
    fun tick() = tick(Instant.now())

    internal fun tick(now: Instant) {
        if (stopped) return
        try {
            service.retryDue(now)
        } catch (err: DataAccessException) {
            log("times-up-api", "warn", "webhook retry failed", mapOf("err" to err.javaClass.simpleName))
        } catch (err: IllegalStateException) {
            log("times-up-api", "warn", "webhook retry failed", mapOf("err" to err.javaClass.simpleName))
        }
    }
}
