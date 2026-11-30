package timesupapi.interests

import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import java.text.Normalizer
import java.time.Clock
import java.util.Locale
import java.util.UUID

private const val MIN_W = 0.01
private const val MAX_W = 10.0
private val KINDS = setOf("TOPIC", "ENTITY", "PLACE", "SOURCE")

@Service
class InterestEditorService(private val repo: InterestRepo) {
    internal var clock: Clock = Clock.systemUTC()

    fun rename(userId: UUID, interestId: UUID, newLabel: String): Boolean {
        val label = newLabel.trim()
        if (label.isEmpty()) return false
        val row = repo.findById(interestId).orElse(null) ?: return false
        if (row.userId != userId) return false
        row.label = label
        touch(row)
        repo.save(row)
        return true
    }

    fun setWeight(userId: UUID, interestId: UUID, weight: Double): Boolean {
        if (!weight.isFinite()) return false
        val row = repo.findById(interestId).orElse(null) ?: return false
        if (row.userId != userId) return false
        row.weight = weight.coerceIn(MIN_W, MAX_W)
        touch(row)
        repo.save(row)
        return true
    }

    fun setEnabled(userId: UUID, interestId: UUID, enabled: Boolean): Boolean {
        val row = repo.findById(interestId).orElse(null) ?: return false
        if (row.userId != userId) return false
        row.enabled = enabled
        touch(row)
        repo.save(row)
        return true
    }

    fun changeKind(userId: UUID, interestId: UUID, kind: String): Boolean {
        if (kind !in KINDS) return false
        val row = repo.findById(interestId).orElse(null) ?: return false
        if (row.userId != userId) return false
        row.kind = kind
        touch(row)
        repo.save(row)
        return true
    }

    fun forget(userId: UUID, interestId: UUID, reason: String): Boolean {
        if (reason.isBlank()) return false
        val row = repo.findById(interestId).orElse(null) ?: return false
        if (row.userId != userId) return false
        repo.delete(row)
        return true
    }

    fun addManual(userId: UUID, kind: String, label: String): InterestEntity? {
        if (kind !in KINDS) return null
        val display = Normalizer.normalize(label.trim(), Normalizer.Form.NFKC).replace(Regex("\\s+"), " ")
        if (display.isEmpty()) return null
        val key = display.lowercase(Locale.ROOT).replace("ß", "ss").replace(Regex("\\s+"), " ")
        val existing = repo.findByUserIdAndKindAndKey(userId, kind, key)
        if (existing != null) return existing
        return repo.save(
            InterestEntity(
                userId = userId,
                kind = kind,
                label = display,
                key = key,
                weight = 1.0,
                origin = "manual",
                editedAt = clock.instant(),
            ),
        )
    }

    /** Merge [sourceId] into [targetId], preserving the target identity and summing bounded weight. */
    @Transactional
    fun merge(userId: UUID, sourceId: UUID, targetId: UUID): Boolean {
        if (sourceId == targetId) return false
        val source = repo.findById(sourceId).orElse(null) ?: return false
        val target = repo.findById(targetId).orElse(null) ?: return false
        if (source.userId != userId || target.userId != userId || source.kind != target.kind) return false
        target.weight = (target.weight + source.weight).coerceAtMost(MAX_W)
        target.enabled = target.enabled || source.enabled
        if (target.feedId == null) target.feedId = source.feedId
        touch(target)
        repo.save(target)
        repo.delete(source)
        return true
    }

    private fun touch(row: InterestEntity) {
        row.editedAt = clock.instant()
    }
}
