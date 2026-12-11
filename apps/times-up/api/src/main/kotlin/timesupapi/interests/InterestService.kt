package timesupapi.interests

import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import java.security.MessageDigest
import java.time.Clock
import java.time.Instant
import java.util.UUID

private const val MAX_WEIGHT = 10.0
private const val MIN_WEIGHT = 0.01

@Service
class InterestService(
    private val repo: InterestRepo,
    private val sourceService: SourceService,
    private val batches: ImportBatchService,
    private val importJob: InterestImportJob,
) {
    internal var clock: Clock = Clock.systemUTC()

    /** Parse and report only. No interest, source, or batch row is written. */
    fun preview(topics: String, sources: String): ImportResult {
        val (topicReport, topicLabels) = FollowImportParser.parse(topics)
        val (sourceReport, sourceLabels) = FollowImportParser.parse(sources)
        val canonical = topicLabels.joinToString("\n") { "${it.key}:${it.count}" } + "\n---\n" +
            sourceLabels.joinToString("\n") { "${it.key}:${it.count}" }
        return ImportResult(sha256(canonical), topicReport, sourceReport)
    }

    /** Queue a previewed import once per reader+fingerprint; workers resume from persisted offsets. */
    fun import(userId: UUID, topics: String, sources: String): ImportResult {
        val preview = preview(topics, sources)
        val existing = batches.find(userId, preview.fingerprint)
        if (existing != null) {
            existing.id?.let(importJob::enqueue)
            return preview.copy(batchId = existing.id)
        }
        val (_, topicLabels) = FollowImportParser.parse(topics)
        val (_, sourceLabels) = FollowImportParser.parse(sources)
        val batch = batches.start(userId, preview.fingerprint, topicLabels.size + sourceLabels.size, topics, sources)
        importJob.enqueue(requireNotNull(batch.id))
        return preview.copy(applied = true, batchId = batch.id)
    }

    fun list(userId: UUID): List<InterestEntity> = repo.findByUserIdOrderByWeightDesc(userId)

    fun sources(userId: UUID): List<SourceEntity> = sourceService.list(userId)

    /**
     * R10 scheduled decay. Elapsed time is measured from the latest of
     * last decay, last hit, and creation, and the anchor advances with
     * each applied decay — so daily runs cannot compound the same
     * elapsed slice twice. Per-row half-life governs each interest.
     * Returns how many rows were decayed.
     */
    fun decay(userId: UUID): Int {
        val now = clock.instant()
        val rows = repo.findByUserIdAndEnabled(userId, true)
        var updated = 0
        for (r in rows) {
            val anchor = listOfNotNull(r.lastDecayedAt, r.lastHitAt, r.createdAt).max()
            val days = java.time.Duration.between(anchor, now).toDays().toDouble()
            if (days <= 0) continue
            val halfLifeDays = r.decayHalfLifeDays.coerceAtLeast(1)
            val factor = Math.pow(0.5, days / halfLifeDays)
            r.weight = (r.weight * factor).coerceAtLeast(MIN_WEIGHT)
            r.lastDecayedAt = now
            repo.save(r)
            updated++
        }
        return updated
    }

    private fun sha256(s: String): String {
        val md = MessageDigest.getInstance("SHA-256")
        return md.digest(s.toByteArray(Charsets.UTF_8)).joinToString("") { "%02x".format(it) }
    }
}
