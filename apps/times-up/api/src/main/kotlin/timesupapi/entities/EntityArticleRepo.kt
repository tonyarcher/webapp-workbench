package timesupapi.entities
import org.springframework.data.domain.Pageable
import org.springframework.data.jpa.repository.JpaRepository
import org.springframework.data.jpa.repository.Query
import org.springframework.data.repository.query.Param
import timesupapi.articles.ArticleEntity
import java.time.Instant
import java.util.UUID

/** Library aggregations for entity dossiers (M2), kept out of ArticleRepo. */
interface EntityArticleRepo : JpaRepository<ArticleEntity, String> {
    interface AuthorStats {
        val cnt: Long
        val sources: Long
        val firstSeen: Instant?
        val lastSeen: Instant?
    }

    interface MonthCount {
        val yr: Int
        val mo: Int
        val cnt: Long
    }

    @Query(
        """
        select count(a) as cnt, count(distinct a.feedId) as sources,
               min(a.publishedAt) as firstSeen, max(a.publishedAt) as lastSeen
          from ArticleEntity a
         where a.feedId in :feedIds and a.author = :author
        """,
    )
    fun authorStats(@Param("feedIds") feedIds: Collection<UUID>, @Param("author") author: String): AuthorStats

    @Query(
        """
        select year(a.publishedAt) as yr, month(a.publishedAt) as mo, count(a) as cnt
          from ArticleEntity a
         where a.feedId in :feedIds and a.author = :author
         group by year(a.publishedAt), month(a.publishedAt)
         order by year(a.publishedAt), month(a.publishedAt)
        """,
    )
    fun authorMonths(@Param("feedIds") feedIds: Collection<UUID>, @Param("author") author: String): List<MonthCount>
    fun findByFeedIdInAndAuthorOrderByPublishedAtDesc(
        feedIds: Collection<UUID>,
        author: String,
        pageable: Pageable,
    ): List<ArticleEntity>

    interface AuthorCount {
        val author: String
        val cnt: Long
        val sources: Long
        val firstSeen: Instant
        val lastSeen: Instant
    }

    @Query(
        """
        select a.author as author, count(a) as cnt, count(distinct a.feedId) as sources,
               min(a.publishedAt) as firstSeen, max(a.publishedAt) as lastSeen
          from ArticleEntity a
         where a.feedId in :feedIds and a.author is not null and trim(a.author) <> ''
         group by a.author having count(a) >= :minCount order by count(a) desc
        """,
    )
    fun authorCounts(
        @Param("feedIds") feedIds: Collection<UUID>,
        @Param("minCount") minCount: Long,
        pageable: Pageable,
    ): List<AuthorCount>

    @Query(
        """
        select a.author as author, count(a) as cnt, count(distinct a.feedId) as sources,
               min(a.publishedAt) as firstSeen, max(a.publishedAt) as lastSeen
          from ArticleEntity a
         where a.feedId in :feedIds and a.author is not null and trim(a.author) <> ''
           and a.id in (select t.articleId from ArticleTopicEntity t where t.topicKey in :topicKeys)
         group by a.author having count(a) >= 1 order by count(a) desc
        """,
    )
    fun authorCountsByTopicKeys(
        @Param("feedIds") feedIds: Collection<UUID>,
        @Param("topicKeys") topicKeys: Collection<String>,
        pageable: Pageable,
    ): List<AuthorCount>
}
