package timesupapi.articles
import org.springframework.data.domain.Pageable
import org.springframework.data.jpa.repository.JpaRepository
import org.springframework.data.jpa.repository.JpaSpecificationExecutor
import org.springframework.data.jpa.repository.Modifying
import org.springframework.data.jpa.repository.Query
import org.springframework.data.repository.query.Param
import org.springframework.transaction.annotation.Transactional
import java.time.Instant
import java.util.UUID

interface ArticleCountQueries {

    /** Articles published since the cutoff, grouped for feed health. */
    @Query(
        """
        select a.feedId as feedId, count(a) as cnt from ArticleEntity a
        where a.feedId in :feedIds and a.publishedAt >= :since
        group by a.feedId
        """,
    )
    fun countRecentByFeed(
        @Param("feedIds") feedIds: Collection<UUID>,
        @Param("since") since: Instant,
    ): List<ArticleRepo.RecentCount>

    /** Recent articles whose normLink appears more than once in the same feed. */
    @Query(
        """
        select a.feedId as feedId, count(a) as dupCnt from ArticleEntity a
        where a.feedId in :feedIds and a.publishedAt >= :since and a.normLink is not null
          and a.normLink in (
            select b.normLink from ArticleEntity b
            where b.feedId = a.feedId and b.publishedAt >= :since and b.normLink is not null
            group by b.normLink having count(b) > 1
          )
        group by a.feedId
        """,
    )
    fun countDuplicateRecentByFeed(
        @Param("feedIds") feedIds: Collection<UUID>,
        @Param("since") since: Instant,
    ): List<ArticleRepo.RecentDupeCount>

    @Query(
        """
        select count(a) from ArticleEntity a
        where a.feedId in :feedIds
        """,
    )
    fun countByFeedIdIn(@Param("feedIds") feedIds: Collection<UUID>): Long

    @Query(
        """
        select a from ArticleEntity a
        where a.feedId in :feedIds and a.bodyWords >= :minWords
          and not exists (select 1 from ArticleStateEntity s where s.articleId = a.id and s.userId = :userId and s.read = true)
        order by a.engagement desc
        """,
    )
    fun longformCandidates(
        @Param("userId") userId: UUID,
        @Param("feedIds") feedIds: Collection<UUID>,
        @Param("minWords") minWords: Int,
        pageable: org.springframework.data.domain.Pageable,
    ): List<ArticleEntity>

    @Query(
        """
        select a from ArticleEntity a
        where a.feedId in :feedIds and a.publishedAt >= :since
          and not exists (select 1 from ArticleStateEntity s where s.articleId = a.id and s.userId = :userId and s.read = true)
        order by a.engagement desc
        """,
    )
    fun deepReadCandidates(
        @Param("userId") userId: UUID,
        @Param("feedIds") feedIds: Collection<UUID>,
        @Param("since") since: Instant,
        pageable: org.springframework.data.domain.Pageable,
    ): List<ArticleEntity>

    @Query(
        """
        select s.articleId as articleId, s.readAt as readAt from ArticleStateEntity s
        where s.userId = :userId and s.read = true
        """,
    )
    fun statsReadStates(@Param("userId") userId: UUID): List<ArticleRepo.StatsReadRow>

    @Query(
        """
        select a.id as id, a.feedId as feedId, a.bodyWords as bodyWords, a.excerpt as excerpt, a.summary as summary
        from ArticleEntity a
        where a.id in (select s.articleId from ArticleStateEntity s where s.userId = :userId and s.read = true)
        """,
    )
    fun statsReadArticles(@Param("userId") userId: UUID): List<ArticleRepo.StatsArticleRow>

    @Query(
        """
        select t.articleId as articleId, t.topicKey as topicKey from ArticleTopicEntity t
        where t.articleId in (select s.articleId from ArticleStateEntity s where s.userId = :userId and s.read = true)
        """,
    )
    fun statsTopicsForReads(@Param("userId") userId: UUID): List<ArticleRepo.StatsTopicRow>

    @Query(
        """
        select count(a) from ArticleEntity a
        where a.feedId = :feedId
          and not exists (
            select 1 from ArticleStateEntity s
            where s.articleId = a.id and s.userId = :userId and s.read = true
          )
        """,
    )
    fun countUnread(@Param("feedId") feedId: UUID, @Param("userId") userId: UUID): Long

    @Query(
        """
        select a.feedId as feedId, count(a) as cnt from ArticleEntity a
        where a.feedId in :feedIds
          and not exists (
            select 1 from ArticleStateEntity s
            where s.articleId = a.id and s.userId = :userId and s.read = true
          )
        group by a.feedId
        """,
    )
    fun countUnreadByFeed(
        @Param("userId") userId: UUID,
        @Param("feedIds") feedIds: Collection<UUID>,
    ): List<ArticleRepo.UnreadCount>
}

/** Recent-article projections for discovery ranking (E2). Kept separate: ArticleCountQueries is at its function ceiling. */
interface RecentArticleQueries {
    interface RecentArticleRow {
        val feedId: UUID
        val articleId: String
    }

    @Query(
        """
        select a.feedId as feedId, a.id as articleId from ArticleEntity a
        where a.publishedAt >= :since
        order by a.publishedAt desc
        """,
    )
    fun recentArticleIdsByFeed(@Param("since") since: Instant, pageable: Pageable): List<RecentArticleRow>

    /** Articles whose full excerpt lives in the object store (tier count). */
    fun countByExcerptKeyIsNotNull(): Long

    fun findByExcerptKeyIn(excerptKeys: Collection<String>): List<ArticleEntity>

    fun countByExcerptKey(@Param("excerptKey") excerptKey: String): Long

    @Query(value = "select pg_advisory_xact_lock(hashtextextended(:storageKey, 0))", nativeQuery = true)
    fun lockStorageKey(@Param("storageKey") storageKey: String)

    /** Total articles beyond the per-feed cap across all feeds (retention preview). */
    @Query(
        value = """
        SELECT COALESCE(SUM(cnt - :cap), 0) FROM (
            SELECT COUNT(*) AS cnt FROM articles GROUP BY feed_id HAVING COUNT(*) > :cap
        ) overflow
        """,
        nativeQuery = true,
    )
    fun countOverflowBeyond(@Param("cap") cap: Int): Long

    /** Feeds currently over the per-feed cap, worst first (retention sweep). */
    @Query(
        value = """
        SELECT feed_id FROM articles GROUP BY feed_id HAVING COUNT(*) > :cap ORDER BY COUNT(*) DESC
        """,
        nativeQuery = true,
    )
    fun feedIdsOverflowing(@Param("cap") cap: Int, pageable: Pageable): List<UUID>

    /**
     * Newest `perFeed` articles per requested feed, in one query. The window
     * function bounds each feed inside SQL; a plain LIMIT page ordered by
     * feed would let the first feed starve every later candidate.
     */
    @Query(
        value = """
        SELECT ranked.feed_id AS "feedId", ranked.id AS "articleId" FROM (
            SELECT id, feed_id,
                   ROW_NUMBER() OVER (PARTITION BY feed_id ORDER BY published_at DESC) AS rn
              FROM articles
             WHERE feed_id IN (:feedIds) AND published_at >= CAST(:since AS timestamptz)
        ) ranked
         WHERE ranked.rn <= :perFeed
        """,
        nativeQuery = true,
    )
    fun recentArticleIdsByFeedPerFeed(
        @Param("feedIds") feedIds: Collection<UUID>,
        @Param("since") since: Instant,
        @Param("perFeed") perFeed: Int,
    ): List<RecentArticleRow>
}

interface ArticleRepo :
    JpaRepository<ArticleEntity, String>,
    JpaSpecificationExecutor<ArticleEntity>,
    ArticleCountQueries,
    RecentArticleQueries {
    fun findByFeedIdAndGuid(feedId: UUID, guid: String): ArticleEntity?
    fun findByFeedIdOrderByPublishedAtDesc(feedId: UUID, page: Pageable): List<ArticleEntity>
    fun findByFeedIdAndNormLink(feedId: UUID, normLink: String): ArticleEntity?
    fun findByNormLinkAndFeedIdIn(normLink: String, feedIds: Collection<UUID>): List<ArticleEntity>
    fun findByFeedIdIn(feedIds: Collection<UUID>): List<ArticleEntity>
    fun findByFeedIdInAndPublishedAtGreaterThanEqualOrderByPublishedAtDesc(
        feedIds: Collection<UUID>,
        since: Instant,
        pageable: Pageable,
    ): List<ArticleEntity>

    interface StatsReadRow {
        val articleId: String
        val readAt: Instant?
    }

    interface StatsArticleRow {
        val id: String
        val feedId: UUID
        val bodyWords: Int?
        val excerpt: String?
        val summary: String?
    }

    interface StatsTopicRow {
        val articleId: String
        val topicKey: String
    }

    interface ArticleFeedRow {
        val id: String
        val feedId: UUID
    }

    @Query("select a.id as id, a.feedId as feedId from ArticleEntity a where a.id in :ids")
    fun findFeedIdsByIdIn(@Param("ids") ids: Collection<String>): List<ArticleFeedRow>

    interface ExcerptRow {
        val id: String
        val excerpt: String
    }

    /** Full excerpts not yet in the object store, oldest first. */
    @Query(
        """
        select a.id as id, a.excerpt as excerpt from ArticleEntity a
        where a.excerptKey is null
          and a.fetchedAt >= :cutoff
          and a.excerpt is not null
          and length(a.excerpt) > 0
        order by a.fetchedAt asc
        """,
    )
    fun excerptOffloadCandidates(cutoff: Instant, page: Pageable): List<ExcerptRow>

    /** Store the pointer and trim the local copy in one write, if the text did not change meanwhile. */
    @Modifying
    @Query(
        """
        update ArticleEntity a
           set a.excerptKey = :key, a.excerptBytes = :bytes, a.excerpt = :head
         where a.id = :id and a.excerptKey is null and a.excerpt = :source
        """,
    )
    fun markExcerptOffloaded(
        @Param("id") id: String,
        @Param("key") key: String,
        @Param("bytes") bytes: Long,
        @Param("head") head: String,
        @Param("source") source: String,
    ): Int

    /** Exact body word count for list-row reading time; written with the body. */
    @Transactional
    @Modifying
    @Query("update ArticleEntity a set a.bodyWords = :words where a.id = :id")
    fun setBodyWords(@Param("id") id: String, @Param("words") words: Int): Int

    interface RecentCount {
        val feedId: UUID
        val cnt: Long
    }

    interface RecentDupeCount {
        val feedId: UUID
        val dupCnt: Long
    }

    interface UnreadCount {
        val feedId: UUID
        val cnt: Long
    }
}
