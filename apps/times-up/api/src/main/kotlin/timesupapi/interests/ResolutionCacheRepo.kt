package timesupapi.interests

import org.springframework.data.jpa.repository.JpaRepository
import org.springframework.data.jpa.repository.Query
import java.time.Instant
import java.util.UUID

interface ResolutionCacheRepo : JpaRepository<ResolutionCacheEntity, UUID> {
    fun findByLabelKey(labelKey: String): ResolutionCacheEntity?
    fun findByLabelKeyIn(labelKeys: Collection<String>): List<ResolutionCacheEntity>

    @Query(
        value = "SELECT * FROM resolution_cache WHERE host IS NOT NULL AND feed_urls IS NULL " +
            "AND next_attempt_at IS NULL ORDER BY last_checked_at ASC LIMIT 50",
        nativeQuery = true,
    )
    fun findDueWithoutRetry(): List<ResolutionCacheEntity>

    @Query(
        value = "SELECT * FROM resolution_cache WHERE host IS NOT NULL AND feed_urls IS NULL " +
            "AND next_attempt_at <= :at ORDER BY last_checked_at ASC LIMIT 50",
        nativeQuery = true,
    )
    fun findDueBefore(at: Instant): List<ResolutionCacheEntity>

    @Query(value = "SELECT count(c) FROM ResolutionCacheEntity c WHERE c.host IS NOT NULL")
    fun countByHostIsNotNull(): Long

    @Query(value = "SELECT count(c) FROM ResolutionCacheEntity c WHERE c.feedUrls IS NOT NULL")
    fun countByFeedUrlsIsNotNull(): Long

    @Query(
        value = "SELECT count(c) FROM ResolutionCacheEntity c " +
            "WHERE c.nextAttemptAt IS NOT NULL AND c.nextAttemptAt <= :at",
    )
    fun countDueRetries(at: Instant): Long
}
