package timesupapi.interests

import org.springframework.beans.factory.DisposableBean
import org.springframework.scheduling.annotation.Scheduled
import org.springframework.stereotype.Component
import java.time.Clock
import java.time.Instant
import java.util.concurrent.atomic.AtomicBoolean

private const val DEFAULT_BATCH = 10
private const val DEFAULT_MIN_DELAY_MS = 200L
private const val HOST_WINDOW_MS = 1_000L
private const val HOST_MAX = 1
private const val RESOLUTION_TICK_MS = 60_000L

/**
 * R21 bounded source resolver. Spring's scheduler invokes one tick at a time;
 * the atomic guard also makes manual/overlapping ticks single-flight. Every
 * loop checks the stop flag, and [destroy] stops the job with the application.
 */
@Component
class ResolutionJob(
    private val sources: SourceRepo,
    private val resolver: ResolutionService,
    private val cache: ResolutionCacheRepo,
    private val flags: InterestFlagsService,
    private val batches: ImportBatchService,
) : DisposableBean {
    internal var clock: Clock = Clock.systemUTC()
    internal var batchSize: Int = envInt("SOURCE_RESOLUTION_BATCH", DEFAULT_BATCH).coerceAtLeast(1)
    internal var minDelayMs: Long = envLong("SOURCE_RESOLUTION_MIN_DELAY_MS", DEFAULT_MIN_DELAY_MS).coerceAtLeast(0L)
    internal var sleeper: (Long) -> Unit = Thread::sleep
    internal var limiter = ResolutionRateLimiter({ clock.instant() }, minDelayMs, HOST_WINDOW_MS, HOST_MAX)

    private val running = AtomicBoolean(false)
    private val stopped = AtomicBoolean(false)

    fun isRunning(): Boolean = running.get() && !stopped.get()

    @Scheduled(fixedDelay = RESOLUTION_TICK_MS)
    fun scheduledTick() {
        tick()
    }

    fun tick(): Int {
        if (stopped.get() || !flags.flags().resolutionEnabled || !running.compareAndSet(false, true)) return 0
        try {
            return processBatch()
        } finally {
            running.set(false)
        }
    }

    private fun processBatch(): Int {
        val labels = sources.findTop50ByResolvedFalseOrderByCreatedAtAsc()
            .filter { row ->
                val batchId = row.batchId
                batchId == null || batches.status(row.userId, batchId)?.state != "stopped"
            }
            .map { it.key }
            .distinct()
            .take(batchSize)
        var processed = 0
        for (label in labels) {
            if (stopped.get()) break
            if (processLabel(label)) processed++
        }
        return processed
    }

    private fun processLabel(label: String): Boolean {
        val now = clock.instant()
        val cached = cache.findByLabelKey(label)
        if (cached?.host != null) {
            apply(label, ResolutionOutcome(cached.host, cached.confidence, null), now)
            return false
        }
        if (cached?.nextAttemptAt?.isAfter(now) == true || !acquire()) return false
        val outcome = resolve(label) ?: return false
        apply(label, outcome, clock.instant())
        if (minDelayMs > 0L) sleeper(minDelayMs)
        return true
    }

    private fun acquire(): Boolean {
        val delay = limiter.delayMs("news.google.com", clock.instant())
        if (delay > 0L) sleeper(delay)
        if (stopped.get()) return false
        return limiter.tryAcquire("news.google.com", clock.instant())
    }

    private fun resolve(label: String): ResolutionOutcome? = try {
        resolver.resolve(label)
    } catch (_: IllegalArgumentException) {
        null
    } catch (_: RuntimeException) {
        null
    }

    private fun apply(label: String, outcome: ResolutionOutcome, now: Instant) {
        val rows = sources.findByKeyIn(listOf(label))
        if (rows.isEmpty()) return
        for (row in rows) {
            row.host = outcome.host
            row.resolved = outcome.host != null
            row.confidence = outcome.confidence
            row.lastCheckedAt = now
        }
        sources.saveAll(rows)
        rows.mapNotNull { it.batchId }.distinct().forEach(batches::refresh)
    }

    override fun destroy() {
        stopped.set(true)
    }
}

private fun envLong(name: String, default: Long): Long = System.getenv(name)?.toLongOrNull() ?: default

private fun envInt(name: String, default: Int): Int = System.getenv(name)?.toIntOrNull() ?: default
