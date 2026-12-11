package timesupapi.websub
import org.springframework.beans.factory.annotation.Value
import org.springframework.scheduling.annotation.Scheduled
import org.springframework.stereotype.Component
import timesupapi.jobs.runJob
import java.time.Instant
import java.util.UUID

/** Renews hub subscriptions on a tick. Failures stay queued for the next tick. */
@Component
class WebsubManager(
    private val rows: WebsubRepo,
    private val hubs: WebsubHubClient,
    private val subs: WebsubService,
    @Value("\${WEBSUB_CALLBACK_BASE_URL:}") private val baseUrl: String,
    private val recorder: timesupapi.jobs.JobRunRecorder? = null,
) {
    @Scheduled(fixedDelayString = "\${WEBHUB_TICK_MS:300000}")
    fun tick() {
        recorder.runJob("websub") { tickInternal() }
    }

    private fun tickInternal() {
        if (baseUrl.isBlank()) return
        val now = Instant.now()
        for (row in subs.dueRows(now)) subscribeRow(row, now)
    }

    private fun subscribeRow(row: WebsubEntity, now: Instant) {
        val callback = websubCallbackUrl(baseUrl, row.feedId, row.secret)
        val status = try {
            hubs.subscribe(row.hubUrl, row.topicUrl, callback, row.secret, WebsubService.LEASE_DEFAULT_SECONDS)
        } catch (_: java.io.IOException) {
            return
        } catch (_: IllegalArgumentException) {
            return
        }
        if (status in 200..299) {
            // The hub may verify synchronously, racing this save: the conditional
            // update never downgrades a row the callback persisted as ACTIVE.
            subs.markPendingIfNotActive(row.feedId, now)
        }
    }
}

/** Public push target the hub calls back: the secret rides as an unguessable token. */
internal fun websubCallbackUrl(base: String, feedId: UUID, secret: String): String =
    base.trimEnd('/') + "/websub/callback/" + feedId + "?token=" + secret
