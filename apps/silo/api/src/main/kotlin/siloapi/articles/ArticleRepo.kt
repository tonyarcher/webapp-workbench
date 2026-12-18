package siloapi.articles

import org.springframework.data.domain.Pageable
import org.springframework.data.jpa.repository.JpaRepository
import java.time.Instant
import java.util.UUID

interface ArticleRepo : JpaRepository<ArticleEntity, String> {
    fun findByFeedIdOrderByPublishedAtDesc(feedId: UUID, pageable: Pageable): List<ArticleEntity>

    /** Cross-feed recency for metadata consumers (e.g. the Eightball Wire pool). */
    fun findByOrderByPublishedAtDesc(pageable: Pageable): List<ArticleEntity>

    fun findByPublishedAtGreaterThanEqualOrderByPublishedAtDesc(
        since: java.time.Instant,
        pageable: Pageable,
    ): List<ArticleEntity>

    fun findByPublishedAtGreaterThanEqualAndFeedIdInOrderByPublishedAtDesc(
        since: java.time.Instant,
        feedIds: Collection<java.util.UUID>,
        pageable: Pageable,
    ): List<ArticleEntity>

    fun findByPublishedAtBeforeOrderByPublishedAtAsc(cutoff: Instant, pageable: Pageable): List<ArticleEntity>

    fun findByPublishedAtBeforeAndIdNotInOrderByPublishedAtAsc(
        cutoff: Instant,
        excludedIds: Collection<String>,
        pageable: Pageable,
    ): List<ArticleEntity>

    fun findByOrderByPublishedAtAsc(pageable: Pageable): List<ArticleEntity>

    fun findByIdNotInOrderByPublishedAtAsc(excludedIds: Collection<String>, pageable: Pageable): List<ArticleEntity>
}
