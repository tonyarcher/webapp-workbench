package timesupapi.articles

import org.springframework.data.domain.Pageable
import org.springframework.data.jpa.repository.JpaRepository
import org.springframework.data.jpa.repository.Modifying
import org.springframework.data.jpa.repository.Query
import org.springframework.data.repository.query.Param
import java.time.Instant

/** Excerpt object-store purge surface (R13 minimization), split from ArticleRepo for detekt limits. */
interface ArticleExcerptRepo : JpaRepository<ArticleEntity, String> {
    interface ExcerptPurgeRow {
        val id: String
        val excerptKey: String
    }

    /** Full excerpts old enough to purge from the object store, oldest first. */
    @Query(
        """
        select a.id as id, a.excerptKey as excerptKey from ArticleEntity a
        where a.excerptKey is not null
          and a.fetchedAt < :cutoff
        order by a.fetchedAt asc
        """,
    )
    fun excerptPurgeCandidates(@Param("cutoff") cutoff: Instant, page: Pageable): List<ExcerptPurgeRow>

    /** Drop the object-store pointer (head text stays), if it still points at key. */
    @Modifying
    @Query(
        """
        update ArticleEntity a
           set a.excerptKey = null, a.excerptBytes = 0
         where a.id = :id and a.excerptKey = :key
        """,
    )
    fun clearExcerptOffloaded(@Param("id") id: String, @Param("key") key: String): Int
}
