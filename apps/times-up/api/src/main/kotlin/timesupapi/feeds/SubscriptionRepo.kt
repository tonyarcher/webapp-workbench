package timesupapi.feeds
import org.springframework.data.jpa.repository.JpaRepository
import org.springframework.data.jpa.repository.Query
import org.springframework.data.repository.query.Param
import java.time.Instant
import java.util.UUID

interface SubscriptionRepo : JpaRepository<SubscriptionEntity, SubscriptionId> {
    @Query("select s.feedId from SubscriptionEntity s where s.userId = :userId")
    fun findFeedIdsByUserId(@Param("userId") userId: UUID): List<UUID>

    @Query(
        value = """
        SELECT max(u.last_seen_at) FROM subscriptions s
        JOIN users u ON u.id = s.user_id
        WHERE s.feed_id = :feedId
        """,
        nativeQuery = true,
    )
    fun findMaxLastSeenByFeedId(@Param("feedId") feedId: UUID): Instant?

    fun existsByUserIdAndFeedId(userId: UUID, feedId: UUID): Boolean
    fun deleteByUserIdAndFeedId(userId: UUID, feedId: UUID)
    fun countByFeedId(feedId: UUID): Long

    interface PairRow {
        val feedA: UUID
        val feedB: UUID
        val readerCount: Long
    }

    /** Aggregate co-subscription counts per feed pair; counts only, never a person. */
    @Query(
        """
        select s1.feedId as feedA, s2.feedId as feedB, count(distinct s1.userId) as readerCount
          from SubscriptionEntity s1, SubscriptionEntity s2
         where s1.feedId < s2.feedId
           and s1.userId = s2.userId
           and (s1.feedId in :feedIds or s2.feedId in :feedIds)
         group by s1.feedId, s2.feedId
        """,
    )
    fun coSubscriptionCounts(@Param("feedIds") feedIds: Collection<UUID>): List<PairRow>
}
