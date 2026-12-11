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
 * R5 bounded topic sensors: hourly, rotate Google News sensor feeds from
 * each user's top enabled TOPIC interests. TopicSensorService caps the
 * rotation at MAX_SENSORS per user and the flag is the kill switch, so a
 * tick is a bounded set of feed/subscription upserts. Single-flight: an
 * overlapping tick is skipped, never queued.
 */
@Component
class TopicSensorJob(
    private val interests: InterestRepo,
    private val sensors: TopicSensorService,
    private val flags: InterestFlagsService,
    private val recorder: timesupapi.jobs.JobRunRecorder? = null,
) {
    @Volatile private var stopped = false
    private val running = AtomicBoolean(false)

    @PreDestroy
    fun stop() {
        stopped = true
    }

    @Scheduled(fixedDelayString = "\${INTERESTS_SENSOR_TICK_MS:3600000}", initialDelay = 60_000)
    fun scheduledTick() {
        recorder.runJob("topic-sensors") { tick() }
    }

    /** One rotation pass over every user with enabled topics. Returns sensors ensured. */
    fun tick(): Int {
        if (stopped || !flags.flags().sensorsEnabled) return 0
        if (!running.compareAndSet(false, true)) return 0
        return try {
            val userIds = interests.findUserIdsWithEnabledKind(InterestKind.TOPIC.name)
            val ensured = userIds.sumOf { userId -> rotateOne(userId) }
            if (ensured > 0) {
                log(
                    "times-up-api",
                    "info",
                    "topic sensor rotation",
                    mapOf("sensors" to ensured, "users" to userIds.size),
                )
            }
            ensured
        } finally {
            running.set(false)
        }
    }

    /** One user's rotation, isolated: a failure or shutdown mid-pass skips
     *  only that user and the tick continues with the rest. */
    private fun rotateOne(userId: UUID): Int {
        if (stopped) return 0
        return try {
            rotateUser(userId)
        } catch (err: DataAccessException) {
            log(
                "times-up-api",
                "warn",
                "topic sensor rotation failed for user",
                mapOf("error" to (err.message ?: err.javaClass.simpleName)),
            )
            0
        }
    }

    private fun rotateUser(userId: UUID): Int {
        val topics = interests.findByUserIdOrderByWeightDesc(userId)
            .filter { it.kind == InterestKind.TOPIC.name && it.enabled }
            .map { it.label }
        if (topics.isEmpty()) return 0
        return sensors.rotate(userId, topics).size
    }
}
