package timesupapi.interests
import jakarta.annotation.PreDestroy
import org.springframework.dao.DataAccessException
import org.springframework.scheduling.annotation.Scheduled
import org.springframework.stereotype.Component
import timesupapi.jobs.runJob
import timesupapi.platform.log.log
import java.util.UUID
import java.util.concurrent.atomic.AtomicBoolean

/**
 * R10 scheduled weight decay: daily pass over every user with enabled
 * interests. InterestService.decay is anchored per row, so a daily tick
 * only ever applies the newly elapsed slice. Single-flight; one user's
 * failure does not abort the pass.
 */
@Component
class InterestDecayJob(
    private val interests: InterestService,
    private val repo: InterestRepo,
    private val flags: InterestFlagsService,
    private val recorder: timesupapi.jobs.JobRunRecorder? = null,
) {
    @Volatile private var stopped = false
    private val running = AtomicBoolean(false)

    @PreDestroy
    fun stop() {
        stopped = true
    }

    @Scheduled(fixedDelayString = "\${INTERESTS_DECAY_TICK_MS:86400000}", initialDelay = 120_000)
    fun scheduledTick() {
        recorder.runJob("interest-decay") { tick() }
    }

    /** One decay pass over all users with enabled interests. Returns rows decayed. */
    fun tick(): Int {
        if (stopped || !flags.flags().decayEnabled) return 0
        if (!running.compareAndSet(false, true)) return 0
        return try {
            val userIds = repo.findUserIdsWithEnabled()
            val updated = userIds.sumOf { userId -> decayOne(userId) }
            if (updated > 0) {
                log(
                    "times-up-api",
                    "info",
                    "interest weight decay",
                    mapOf("decayed" to updated, "users" to userIds.size),
                )
            }
            updated
        } finally {
            running.set(false)
        }
    }

    private fun decayOne(userId: UUID): Int {
        if (stopped) return 0
        return try {
            interests.decay(userId)
        } catch (err: DataAccessException) {
            log(
                "times-up-api",
                "warn",
                "interest decay failed for user",
                mapOf("error" to (err.message ?: err.javaClass.simpleName)),
            )
            0
        }
    }
}
