package timesupapi.interests

import org.springframework.http.HttpStatus
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import org.springframework.transaction.support.TransactionSynchronization
import org.springframework.transaction.support.TransactionSynchronizationManager
import timesupapi.jobs.JobRunRecorder
import timesupapi.platform.ApiException
import timesupapi.policy.AuditService
import timesupapi.silo.SiloInterestPublisher
import timesupapi.silo.publishInterestQuietly
import java.security.MessageDigest
import java.time.Clock
import java.time.Instant
import java.util.UUID

private const val TOKEN_BUCKET_SECONDS = 900L
private const val TOKEN_CHARS = 32
private const val RESOLUTION_JOB_ID = "resolution"

data class ImportBatchOpsJson(
    val id: UUID,
    val fingerprintPrefix: String,
    val state: String,
    val parsed: Int,
    val resolved: Int,
    val discovered: Int,
    val failed: Int,
    val pending: Int,
    val topicOffset: Int,
    val sourceOffset: Int,
    val createdAt: Long,
    val updatedAt: Long,
)

data class ResolverOpsJson(
    val enabled: Boolean,
    val paused: Boolean,
    val running: Boolean,
    val pendingSources: Long,
    val cacheTotal: Long,
    val cacheWithHost: Long,
    val cacheWithFeeds: Long,
    val cacheDueRetries: Long,
    val lastFinishedAt: Long?,
    val lastDurationMs: Long?,
    val lastError: String?,
    val consecutiveFailures: Int,
    val batchSize: Int,
    val minDelayMs: Long,
    val hourlyLimit: Int,
)

data class PromotionOpsJson(
    val enabled: Boolean,
    val cachedBuiltAt: Long?,
    val cacheAgeMs: Long?,
    val rowCount: Int,
    val reasonCounts: Map<String, Int>,
    val lastPublishAt: Long?,
    val lastPublishOk: Boolean?,
    val lastPublishError: String?,
)

data class InterestBudgetsJson(
    val importEnabled: Boolean,
    val resolutionEnabled: Boolean,
    val sensorsEnabled: Boolean,
    val promotionEnabled: Boolean,
    val decayEnabled: Boolean,
    val maxImportsPerDay: Int,
    val maxImportanceCallsPerDay: Int,
    val importsToday: Long,
)

data class AdminInterestOpsJson(
    val batches: List<ImportBatchOpsJson>,
    val resolver: ResolverOpsJson,
    val promotion: PromotionOpsJson,
    val budgets: InterestBudgetsJson,
)

data class ImportCancelPreviewJson(val batchId: UUID, val state: String, val pending: Int, val confirmToken: String)

/**
 * Q7 interest-graph operator surface: the operator's own import batches,
 * the global resolver queue (counts only, never labels), the operator's
 * promotion-lane cache, and the last Silo publish outcome. Times Up stays
 * authoritative here; Silo brokers the snapshot to consumers (Eightball
 * views), so publish health is part of this panel. Mutations are
 * pause/cancel/rebuild only, each audited; cancel is dry-run-first with
 * a confirm token like Q5 bulk removal. No budget edits (Q11).
 */
@Service
class AdminInterestOpsService(
    private val batches: ImportBatchRepo,
    private val recorder: JobRunRecorder,
    private val lane: PromotionLaneService,
    private val importJob: InterestImportJob,
    private val audit: AuditService,
    private val projections: AdminInterestOpsProjections,
    private val siloPublisher: SiloInterestPublisher? = null,
) {
    internal var clock: Clock = Clock.systemUTC()

    fun ops(userId: UUID): AdminInterestOpsJson = projections.ops(userId, clock.instant())

    @Transactional
    fun setBatchPaused(userId: UUID, batchId: UUID, paused: Boolean) {
        val row = ownBatch(userId, batchId)
        if (paused && row.state != "running") {
            throw ApiException(HttpStatus.BAD_REQUEST, "only a running batch can be paused")
        }
        if (!paused && row.state != "paused") {
            throw ApiException(HttpStatus.BAD_REQUEST, "only a paused batch can be resumed")
        }
        row.state = if (paused) "paused" else "running"
        row.updatedAt = clock.instant()
        batches.save(row)
        if (!paused) enqueueAfterCommit(batchId)
        audit.record(
            userId,
            if (paused) "admin.interests.importPause" else "admin.interests.importResume",
            "batch=$batchId",
        )
    }

    fun previewCancel(userId: UUID, batchId: UUID): ImportCancelPreviewJson {
        val row = ownBatch(userId, batchId)
        requireCancellable(row)
        return ImportCancelPreviewJson(batchId, row.state, row.pending, cancelToken(row, clock.instant()))
    }

    @Transactional
    fun applyCancel(userId: UUID, batchId: UUID, token: String) {
        val row = ownBatch(userId, batchId)
        requireCancellable(row)
        if (token != cancelToken(row, clock.instant())) {
            throw ApiException(HttpStatus.BAD_REQUEST, "confirmation token mismatch")
        }
        val pending = row.pending
        row.state = "stopped"
        row.updatedAt = clock.instant()
        batches.save(row)
        audit.record(userId, "admin.interests.importCancel", "batch=$batchId pending=$pending")
    }

    fun setResolverPaused(userId: UUID, paused: Boolean) {
        recorder.setPaused(RESOLUTION_JOB_ID, paused)
        audit.record(
            userId,
            if (paused) "admin.interests.resolverPause" else "admin.interests.resolverResume",
            "job=$RESOLUTION_JOB_ID",
        )
    }

    /** Invalidate and rebuild the operator's lane (bounded existing seam), then republish to Silo. */
    fun rebuildPromotion(userId: UUID): PromotionOpsJson {
        lane.invalidate(userId)
        val result = lane.build(userId)
        siloPublisher?.let { publishInterestQuietly(it, userId) }
        audit.record(userId, "admin.interests.promotionRebuild", "rows=" + result.rows.size)
        return projections.promotionOps(userId, clock.instant(), result)
    }

    /**
     * Enqueue only after commit: the import worker reads the batch row on
     * its own thread, so enqueueing inside the transaction can race the
     * still-uncommitted paused state and drop the resume.
     */
    private fun enqueueAfterCommit(batchId: UUID) {
        if (!TransactionSynchronizationManager.isSynchronizationActive()) {
            importJob.enqueue(batchId)
            return
        }
        TransactionSynchronizationManager.registerSynchronization(
            object : TransactionSynchronization {
                override fun afterCommit() {
                    importJob.enqueue(batchId)
                }
            },
        )
    }

    private fun ownBatch(userId: UUID, batchId: UUID): ImportBatchEntity {
        val row = batches.findById(batchId).orElse(null)
        if (row == null || row.userId != userId) {
            throw ApiException(HttpStatus.NOT_FOUND, "import batch not found")
        }
        return row
    }

    private fun requireCancellable(row: ImportBatchEntity) {
        if (row.state != "running" && row.state != "paused") {
            throw ApiException(HttpStatus.BAD_REQUEST, "only a running or paused batch can be cancelled")
        }
    }
}

/** Stateless confirm token bound to batch id, state, pending count, and a 15-minute bucket. */
private fun cancelToken(row: ImportBatchEntity, now: Instant): String {
    val bucket = now.epochSecond / TOKEN_BUCKET_SECONDS
    val material = listOf(row.id.toString(), row.state, row.pending.toString(), bucket.toString()).joinToString("|")
    val digest = MessageDigest.getInstance("SHA-256").digest(material.toByteArray(Charsets.UTF_8))
    return digest.joinToString("") { "%02x".format(it) }.take(TOKEN_CHARS)
}
