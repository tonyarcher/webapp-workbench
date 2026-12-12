package timesupapi.websub

import org.springframework.data.jpa.repository.JpaRepository
import org.springframework.data.jpa.repository.Modifying
import org.springframework.data.jpa.repository.Query
import org.springframework.data.repository.query.Param
import java.time.Instant
import java.util.UUID

interface WebsubRepo : JpaRepository<WebsubEntity, UUID> {
    /**
     * Race-safe first insert: concurrent ingest/push discovery for the same feed
     * must not collide on the feed_id primary key (the loser would roll back the
     * whole ingest transaction that discovered the hub).
     */
    @Modifying
    @Query(
        value = """
        INSERT INTO websub_subscriptions (feed_id, hub_url, topic_url, secret, status, created_at, updated_at)
        VALUES (:feedId, :hubUrl, :topicUrl, :secret, 'discovered', :now, :now)
        ON CONFLICT (feed_id) DO NOTHING
        """,
        nativeQuery = true,
    )
    fun insertIfAbsent(
        @Param("feedId") feedId: UUID,
        @Param("hubUrl") hubUrl: String,
        @Param("topicUrl") topicUrl: String,
        @Param("secret") secret: String,
        @Param("now") now: Instant,
    ): Int

    /**
     * Atomic pending transition: a hub verification landing between a re-read and a
     * save must never be downgraded back to pending, so the guard lives in SQL.
     */
    @Modifying
    @Query(
        value = """
        UPDATE websub_subscriptions SET status = 'pending', updated_at = :now
        WHERE feed_id = :feedId AND status <> 'active'
        """,
        nativeQuery = true,
    )
    fun markPendingIfNotActive(@Param("feedId") feedId: UUID, @Param("now") now: Instant): Int
}
