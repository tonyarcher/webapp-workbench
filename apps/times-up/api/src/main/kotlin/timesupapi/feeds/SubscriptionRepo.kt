package timesupapi.feeds
import org.springframework.data.domain.Pageable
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

    fun findByFeedId(feedId: UUID): List<SubscriptionEntity>

    @org.springframework.transaction.annotation.Transactional
    @org.springframework.data.jpa.repository.Modifying
    fun deleteByFeedId(feedId: UUID)

    interface PairRow {
        val feedA: UUID
        val feedB: UUID
        val readerCount: Long
    }

    /**
     * Co-reader counts for one source feed against every other feed, largest
     * first. Bounded by the source feed's subscribers (not by the caller's
     * whole subscription list, which made the old pair query scan ~all pairs
     * touching any owned feed). Counts only, never a person.
     */
    @Query(
        """
        select s2.feedId as feedA, s1.feedId as feedB, count(distinct s1.userId) as readerCount
          from SubscriptionEntity s1, SubscriptionEntity s2
         where s1.userId = s2.userId
           and s1.feedId = :feedId
           and s2.feedId <> :feedId
         group by s2.feedId, s1.feedId
         order by count(distinct s1.userId) desc
        """,
    )
    fun coReaderCountsFor(@Param("feedId") feedId: UUID, pageable: Pageable): List<PairRow>
}
