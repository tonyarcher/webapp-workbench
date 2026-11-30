package timesupapi.interests

import org.springframework.stereotype.Service
import java.time.Clock
import java.util.UUID

@Service
class ImportBatchService(private val repo: ImportBatchRepo, private val sources: SourceBatchRepo) {
    internal var clock: Clock = Clock.systemUTC()

    fun find(userId: UUID, fingerprint: String): ImportBatchEntity? =
        repo.findByUserIdAndFingerprint(userId, fingerprint)

    fun start(
        userId: UUID,
        fingerprint: String,
        parsed: Int,
        topics: String = "",
        sources: String = "",
    ): ImportBatchEntity {
        val existing = repo.findByUserIdAndFingerprint(userId, fingerprint)
        if (existing != null) return existing
        return repo.save(
            ImportBatchEntity(
                userId = userId,
                fingerprint = fingerprint,
                state = "running",
                parsed = parsed,
                pending = parsed,
                topicsText = topics,
                sourcesText = sources,
            ),
        )
    }

    fun advance(batchId: UUID, topicOffset: Int, sourceOffset: Int) {
        val row = repo.findById(batchId).orElse(null) ?: return
        row.topicOffset = topicOffset
        row.sourceOffset = sourceOffset
        row.updatedAt = clock.instant()
        repo.save(row)
    }

    fun progress(batchId: UUID, resolved: Int, discovered: Int, failed: Int, pending: Int) {
        val row = repo.findById(batchId).orElse(null) ?: return
        row.resolved = resolved
        row.discovered = discovered
        row.failed = failed
        row.pending = pending
        row.updatedAt = clock.instant()
        repo.save(row)
    }

    /** Project current source rows into the batch's resumable progress counters. */
    fun refresh(batchId: UUID) {
        val row = repo.findById(batchId).orElse(null) ?: return
        val resolved = sources.countByBatchIdAndResolvedTrue(batchId).toInt()
        val pending = sources.countByBatchIdAndResolvedFalse(batchId).toInt()
        row.resolved = resolved
        row.discovered = sources.countByBatchIdAndValidatedTrue(batchId).toInt()
        row.failed = sources.countByBatchIdAndResolvedFalseAndLastCheckedAtIsNotNull(batchId).toInt()
        row.pending = pending
        if (pending == 0 && row.state == "running") row.state = "done"
        row.updatedAt = clock.instant()
        repo.save(row)
    }

    fun complete(batchId: UUID) {
        val row = repo.findById(batchId).orElse(null) ?: return
        row.state = "done"
        row.pending = 0
        row.updatedAt = clock.instant()
        repo.save(row)
    }

    fun cancel(userId: UUID, batchId: UUID): Boolean {
        val row = repo.findById(batchId).orElse(null) ?: return false
        if (row.userId != userId) return false
        row.state = "stopped"
        row.updatedAt = clock.instant()
        repo.save(row)
        return true
    }

    fun status(userId: UUID, batchId: UUID): ImportBatchEntity? =
        repo.findById(batchId).orElse(null)?.takeIf { it.userId == userId }

    fun status(userId: UUID): List<ImportBatchEntity> = repo.findByUserIdOrderByCreatedAtDesc(userId)

    fun results(userId: UUID, batchId: UUID): List<SourceEntity>? {
        if (status(userId, batchId) == null) return null
        return sources.findByBatchIdAndUserIdOrderByCreatedAtAsc(batchId, userId)
    }
}
