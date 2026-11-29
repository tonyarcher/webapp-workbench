package timesupapi.interests

import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import java.security.MessageDigest
import java.time.Clock
import java.time.Instant
import java.util.UUID

private const val MAX_WEIGHT = 10.0
private const val UPDATE_FACTOR = 0.5
private const val REPEAT_WEIGHT = 0.1
private const val MAX_INITIAL_WEIGHT = 5.0
private const val MIN_WEIGHT = 0.01

@Service
class InterestService(
    private val repo: InterestRepo,
    private val sourceService: SourceService,
    private val batches: ImportBatchService,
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

    /** Apply a previewed import once per reader+fingerprint; exact re-imports are no-ops. */
    @Transactional
    fun import(userId: UUID, topics: String, sources: String): ImportResult {
        val preview = preview(topics, sources)
        val existing = batches.find(userId, preview.fingerprint)
        if (existing != null) return preview.copy(batchId = existing.id)
        val (_, topicLabels) = FollowImportParser.parse(topics)
        val (_, sourceLabels) = FollowImportParser.parse(sources)
        val batch = batches.start(userId, preview.fingerprint, topicLabels.size + sourceLabels.size)
        val now = clock.instant()
        topicLabels.forEachIndexed { i, label -> upsertInterest(userId, InterestKind.TOPIC.name, label, i, now) }
        sourceLabels.forEachIndexed { i, label -> upsertInterest(userId, InterestKind.SOURCE.name, label, i, now) }
        sourceService.importSources(userId, sourceLabels, batch.id)
        batches.refresh(requireNotNull(batch.id))
        return preview.copy(applied = true, batchId = batch.id)
    }

    private fun upsertInterest(userId: UUID, kind: String, pl: ParsedLabel, position: Int, now: Instant) {
        val existing = repo.findByUserIdAndKindAndKey(userId, kind, pl.key)
        val weight = initialWeight(position, pl.count)
        if (existing == null) {
            repo.save(
                InterestEntity(
                    userId = userId,
                    kind = kind,
                    label = pl.display,
                    key = pl.key,
                    weight = weight,
                    origin = "import",
                    createdAt = now,
                ),
            )
        } else {
            existing.weight = (existing.weight + weight * UPDATE_FACTOR).coerceAtMost(MAX_WEIGHT)
            existing.label = pl.display
            repo.save(existing)
        }
    }

    fun list(userId: UUID): List<InterestEntity> = repo.findByUserIdOrderByWeightDesc(userId)

    fun sources(userId: UUID): List<SourceEntity> = sourceService.list(userId)

    fun decay(userId: UUID, halfLifeDays: Int = 30) {
        val now = clock.instant()
        val rows = repo.findByUserIdAndEnabled(userId, true)
        for (r in rows) {
            val last = r.lastHitAt ?: r.createdAt
            val days = java.time.Duration.between(last, now).toDays().toDouble()
            if (days <= 0) continue
            val factor = Math.pow(0.5, days / halfLifeDays)
            r.weight = (r.weight * factor).coerceAtLeast(MIN_WEIGHT)
            repo.save(r)
        }
    }

    private fun initialWeight(position: Int, repeat: Int): Double {
        val posWeight = 1.0 / (position + 1).toDouble()
        val repeatWeight = repeat.toDouble()
        return (posWeight + repeatWeight * REPEAT_WEIGHT).coerceAtMost(MAX_INITIAL_WEIGHT)
    }

    private fun sha256(s: String): String {
        val md = MessageDigest.getInstance("SHA-256")
        return md.digest(s.toByteArray(Charsets.UTF_8)).joinToString("") { "%02x".format(it) }
    }
}
