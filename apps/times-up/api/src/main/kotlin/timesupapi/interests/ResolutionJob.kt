package timesupapi.interests
import org.springframework.beans.factory.DisposableBean
import org.springframework.scheduling.annotation.Scheduled
import org.springframework.stereotype.Component
import timesupapi.jobs.runJob
import java.time.Clock
import java.time.Instant
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.atomic.AtomicBoolean

private const val DEFAULT_BATCH = 10
private const val RESOLUTION_TICK_MS = 60_000L
private const val NANOS_PER_MILLI = 1_000_000L

/**
 * R21 bounded source resolver. A dedicated single-thread worker performs one
 * batch at a time. The atomic guards reject overlapping scheduled ticks, and
 * every loop observes the stop flag before more work starts.
 */
@Component
class ResolutionJob(
    private val sources: SourceRepo,
    private val resolver: ResolutionService,
    private val cache: ResolutionCacheRepo,
    private val flags: InterestFlagsService,
    private val batches: ImportBatchService,
    private val actionLog: InterestActionLogService,
    private val recorder: timesupapi.jobs.JobRunRecorder? = null,
) : DisposableBean {
    internal var clock: Clock = Clock.systemUTC()
    internal var batchSize: Int = resolutionJobEnvInt("SOURCE_RESOLUTION_BATCH", DEFAULT_BATCH).coerceAtLeast(1)
    internal var worker: ExecutorService = Executors.newSingleThreadExecutor { runnable ->
        Thread(runnable, "source-resolution")
    }

    private val running = AtomicBoolean(false)
    private val queued = AtomicBoolean(false)
    private val stopped = AtomicBoolean(false)

    fun isRunning(): Boolean = running.get() && !stopped.get()

    @Scheduled(fixedDelay = RESOLUTION_TICK_MS)
    fun scheduledTick() {
        if (stopped.get() || !flags.flags().resolutionEnabled || !queued.compareAndSet(false, true)) return
        try {
            worker.execute {
                try {
                    recorder.runJob("resolution") { tick() }
                } finally {
                    queued.set(false)
                }
            }
        } catch (_: RejectedExecutionException) {
            queued.set(false)
        }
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
        val now = clock.instant()
        val sourceKeys = sources.findDueUnresolved(now)
            .filter { row ->
                val batchId = row.batchId
                val state = batchId?.let { batches.status(row.userId, it)?.state }
                state == null || (state != "stopped" && state != "paused")
            }
            .map { it.key }
            .distinct()
        val cachedByKey = cache.findByLabelKeyIn(sourceKeys).associateBy { it.labelKey }
        val sourceLabels = sourceKeys.filter { label -> cachedByKey[label]?.nextAttemptAt?.isAfter(now) != true }
        val dueCacheLabels = (
            cache.findDueWithoutRetry() + cache.findDueBefore(now)
            ).map { it.labelKey }
        val labels = (sourceLabels + dueCacheLabels).distinct().take(batchSize)
        var processed = 0
        for (label in labels) {
            if (stopped.get()) break
            if (processLabel(label)) processed++
        }
        return processed
    }

    private fun processLabel(label: String): Boolean {
        val started = System.nanoTime()
        val now = clock.instant()
        val cached = cache.findByLabelKey(label)
        if (cached?.host != null && cached.feedUrls != null) {
            apply(label, ResolutionOutcome(cached.host, cached.confidence, null), now, elapsedMillis(started))
            return false
        }
        if (cached?.nextAttemptAt?.isAfter(now) == true) return false
        val outcome = resolve(label) ?: return false
        if (stopped.get()) return false
        apply(label, outcome, clock.instant(), elapsedMillis(started))
        return true
    }

    private fun resolve(label: String): ResolutionOutcome? = try {
        resolver.resolve(label)
    } catch (_: IllegalArgumentException) {
        null
    } catch (_: RuntimeException) {
        null
    }

    private fun apply(label: String, outcome: ResolutionOutcome, now: Instant, durationMs: Long) {
        val rows = sources.findByKeyIn(listOf(label))
        if (rows.isEmpty()) return
        for (row in rows) {
            row.host = outcome.host
            row.resolved = outcome.host != null
            row.confidence = outcome.confidence
            row.lastCheckedAt = now
            row.nextAttemptAt = outcome.retryAt
        }
        sources.saveAll(rows)
        rows.groupBy { it.userId }.forEach { (userId, userRows) ->
            try {
                actionLog.record(userId, "resolution", userRows.size, userRows.size, durationMs)
            } catch (
                _: Exception,
            ) {}
        }
        rows.mapNotNull { it.batchId }.distinct().forEach(batches::refresh)
    }

    override fun destroy() {
        stopped.set(true)
        queued.set(false)
        worker.shutdownNow()
    }
}

private fun resolutionJobEnvInt(name: String, default: Int): Int = System.getenv(name)?.toIntOrNull() ?: default

private fun elapsedMillis(started: Long): Long = (System.nanoTime() - started) / NANOS_PER_MILLI
