package timesupapi.interests

import org.springframework.stereotype.Service
import java.time.Clock
import java.util.UUID

private const val MAX_ACTION_LIMIT = 50

@Service
class InterestActionLogService(private val repo: InterestActionLogRepo) {
    internal var clock: Clock = Clock.systemUTC()

    fun record(userId: UUID, kind: String, processed: Int, total: Int, durationMs: Long) {
        repo.save(
            InterestActionLogEntity(
                userId = userId,
                kind = kind,
                processed = processed,
                total = total,
                durationMs = durationMs.coerceAtLeast(0L),
                createdAt = clock.instant(),
            ),
        )
    }

    fun recent(userId: UUID, limit: Int = 20): List<InterestActionLogEntity> =
        repo.findTop50ByUserIdOrderByCreatedAtDesc(userId).take(limit.coerceIn(0, MAX_ACTION_LIMIT))
}
