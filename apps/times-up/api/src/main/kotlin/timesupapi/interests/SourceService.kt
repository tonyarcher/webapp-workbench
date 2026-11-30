package timesupapi.interests

import org.springframework.stereotype.Service
import java.time.Clock
import java.time.Instant
import java.util.UUID

private const val MAX_SKIP_REASON = 255

/**
 * Stores imported source labels only. R1 must not resolve publishers or fetch
 * feeds before the reader approves the import; R3/R4 own that later work.
 */
@Service
class SourceService(private val repo: SourceRepo) {
    internal var clock: Clock = Clock.systemUTC()

    fun importSources(userId: UUID, labels: List<ParsedLabel>, batchId: UUID? = null): List<SourceEntity> {
        val out = mutableListOf<SourceEntity>()
        for (label in labels) {
            val existing = repo.findByUserIdAndKey(userId, label.key)
            if (existing != null) {
                existing.label = label.display
                out.add(repo.save(existing))
            } else {
                out.add(
                    repo.save(
                        SourceEntity(
                            userId = userId,
                            label = label.display,
                            key = label.key,
                            batchId = batchId,
                        ),
                    ),
                )
            }
        }
        return out
    }

    fun list(userId: UUID): List<SourceEntity> = repo.findByUserId(userId)

    fun get(userId: UUID, id: UUID): SourceEntity? = repo.findByUserIdAndId(userId, id)

    fun markValidated(userId: UUID, id: UUID, confidence: Double): SourceEntity? {
        val row = get(userId, id) ?: return null
        row.validated = true
        row.confidence = maxOf(row.confidence, confidence)
        return repo.save(row)
    }

    fun linkFeed(userId: UUID, id: UUID, feedId: UUID, host: String?, confidence: Double): SourceEntity? {
        val row = get(userId, id) ?: return null
        row.feedId = feedId
        row.host = host ?: row.host
        row.resolved = true
        row.validated = true
        row.confidence = maxOf(row.confidence, confidence)
        row.skippedAt = null
        row.skipReason = null
        row.nextAttemptAt = null
        return repo.save(row)
    }

    fun skip(userId: UUID, id: UUID, reason: String): SourceEntity? {
        val clean = reason.trim()
        if (clean.isEmpty()) return null
        val row = get(userId, id) ?: return null
        row.skippedAt = clock.instant()
        row.skipReason = clean.take(MAX_SKIP_REASON)
        return repo.save(row)
    }

    fun unlinkFeed(userId: UUID, id: UUID, feedId: UUID): SourceEntity? {
        val row = get(userId, id) ?: return null
        if (row.feedId != feedId) return null
        row.feedId = null
        row.validated = false
        return repo.save(row)
    }

    fun validated(userId: UUID): List<SourceEntity> =
        repo.findByUserId(userId).filter { it.validated && it.skippedAt == null }
}
