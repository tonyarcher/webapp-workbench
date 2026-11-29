package timesupapi.articles

import org.springframework.data.domain.Pageable
import org.springframework.data.jpa.repository.JpaRepository
import org.springframework.data.jpa.repository.Query
import org.springframework.data.repository.query.Param
import java.time.Instant
import java.util.UUID

/** Narrow recent-article query for source picks; keeps [ArticleRepo] focused. */
interface ArticlePickRepo : JpaRepository<ArticleEntity, String> {
    @Query(
        "select a from ArticleEntity a where a.feedId in :feedIds and a.publishedAt >= :since " +
            "order by a.publishedAt desc",
    )
    fun findRecentByFeedIds(
        @Param("feedIds") feedIds: Collection<UUID>,
        @Param("since") since: Instant,
        page: Pageable,
    ): List<ArticleEntity>

    @Query("select a.id from ArticleEntity a where a.feedId = :feedId")
    fun findIdsByFeedId(@Param("feedId") feedId: UUID): List<String>
}
