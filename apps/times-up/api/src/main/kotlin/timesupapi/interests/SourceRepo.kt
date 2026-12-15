package timesupapi.interests

import org.springframework.data.jpa.repository.JpaRepository
import org.springframework.data.jpa.repository.Query
import java.time.Instant
import java.util.UUID

interface SourceRepo : JpaRepository<SourceEntity, UUID> {
    fun findByUserId(userId: UUID): List<SourceEntity>
    fun findByUserIdAndKey(userId: UUID, key: String): SourceEntity?
    fun findByHost(host: String): List<SourceEntity>
    fun findByKeyIn(keys: Collection<String>): List<SourceEntity>
    fun findByUserIdAndId(userId: UUID, id: UUID): SourceEntity?
    fun existsByUserIdAndFeedId(userId: UUID, feedId: UUID): Boolean

    @Query(
        value = "SELECT * FROM sources WHERE resolved = false AND skipped_at IS NULL " +
            "AND (next_attempt_at IS NULL OR next_attempt_at <= :at) ORDER BY created_at ASC",
        nativeQuery = true,
    )
    fun findDueUnresolved(at: Instant): List<SourceEntity>

    @Query(
        value = "SELECT count(*) FROM sources WHERE resolved = false AND skipped_at IS NULL " +
            "AND (next_attempt_at IS NULL OR next_attempt_at <= :at)",
        nativeQuery = true,
    )
    fun countDueUnresolved(at: Instant): Long
}
