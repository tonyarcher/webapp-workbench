package timesupapi.interests
import org.springframework.beans.factory.DisposableBean
import org.springframework.scheduling.annotation.Scheduled
import org.springframework.stereotype.Component
import timesupapi.interests.PromotionLaneService
import timesupapi.jobs.runJob
import timesupapi.silo.SiloInterestPublisher
import timesupapi.silo.publishInterestQuietly
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors

private const val IMPORT_CHUNK = 100
private const val RESUME_TICK_MS = 60_000L
private const val NANOS_PER_MILLI = 1_000_000L

/** Single-flight, chunked import worker. Persisted offsets make restart and cancellation safe. */
@Component
class InterestImportJob(
    private val repo: ImportBatchRepo,
    private val processor: InterestImportProcessor,
    private val batches: ImportBatchService,
    private val actionLog: InterestActionLogService,
    private val recorder: timesupapi.jobs.JobRunRecorder? = null,
    private val siloPublisher: SiloInterestPublisher? = null,
    private val lane: PromotionLaneService? = null,
) : DisposableBean {
    internal var worker = Executors.newSingleThreadExecutor()
    private val queued = ConcurrentHashMap.newKeySet<UUID>()

    @Volatile
    private var stopped = false

    @Scheduled(fixedDelay = RESUME_TICK_MS)
    fun resume() {
        recorder.runJob("interest-import") {
            if (stopped) return@runJob
            repo.findByStateOrderByCreatedAtAsc("running").forEach { batch -> batch.id?.let(::enqueue) }
        }
    }

    fun enqueue(batchId: UUID) {
        if (stopped || !queued.add(batchId)) return
        try {
            worker.execute {
                try {
                    run(batchId)
                } finally {
                    queued.remove(batchId)
                }
            }
        } catch (_: IllegalStateException) {
            queued.remove(batchId)
        }
    }

    internal fun run(batchId: UUID) {
        if (stopped) return
        val batch = repo.findById(batchId).orElse(null) ?: return
        if (batch.state != "running") return
        val started = System.nanoTime()
        val (_, topics) = FollowImportParser.parse(batch.topicsText)
        val (_, sources) = FollowImportParser.parse(batch.sourcesText)
        val topicOffset = processTopics(batch, topics) ?: return
        processSources(batch, sources, topicOffset) ?: return
        if (!active(batchId)) return
        batches.refresh(batchId)
        lane?.invalidate(batch.userId)
        siloPublisher?.let { publishInterestQuietly(it, batch.userId) }
        actionLog.record(
            batch.userId,
            "import",
            topics.size + sources.size,
            topics.size + sources.size,
            elapsed(started),
        )
    }

    private fun processTopics(batch: ImportBatchEntity, topics: List<ParsedLabel>): Int? {
        val batchId = batch.id ?: return null
        var offset = batch.topicOffset
        while (offset < topics.size && active(batchId)) {
            val chunk = topics.drop(offset).take(IMPORT_CHUNK)
            processor.apply(batch.userId, batchId, chunk, emptyList(), offset, batch.sourceOffset)
            offset += chunk.size
        }
        return offset.takeIf { it >= topics.size }
    }

    private fun processSources(batch: ImportBatchEntity, sources: List<ParsedLabel>, topicOffset: Int): Int? {
        val batchId = batch.id ?: return null
        var offset = batch.sourceOffset
        while (offset < sources.size && active(batchId)) {
            val chunk = sources.drop(offset).take(IMPORT_CHUNK)
            processor.apply(batch.userId, batchId, emptyList(), chunk, topicOffset, offset)
            offset += chunk.size
        }
        return offset.takeIf { it >= sources.size }
    }

    private fun active(batchId: UUID): Boolean = !stopped && repo.findById(batchId).orElse(null)?.state == "running"

    override fun destroy() {
        stopped = true
        worker.shutdownNow()
    }
}

private fun elapsed(started: Long): Long = (System.nanoTime() - started) / NANOS_PER_MILLI
