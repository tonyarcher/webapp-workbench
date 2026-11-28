package timesupapi.interests

import org.springframework.stereotype.Service
import java.util.UUID

/**
 * Stores imported source labels only. R1 must not resolve publishers or fetch
 * feeds before the reader approves the import; R3/R4 own that later work.
 */
@Service
class SourceService(private val repo: SourceRepo) {
    fun importSources(userId: UUID, labels: List<ParsedLabel>): List<SourceEntity> {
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
                        ),
                    ),
                )
            }
        }
        return out
    }

    fun list(userId: UUID): List<SourceEntity> = repo.findByUserId(userId)

    fun validated(userId: UUID): List<SourceEntity> = repo.findByUserId(userId).filter { it.validated }
}
