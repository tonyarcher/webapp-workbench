package timesupapi.highlights

import org.springframework.data.jpa.repository.JpaRepository
import org.springframework.data.jpa.repository.Query
import org.springframework.data.repository.query.Param
import java.time.Instant
import java.util.UUID

interface ArticleHighlightRepo : JpaRepository<ArticleHighlightEntity, UUID> {
    fun findByIdAndUserId(id: UUID, userId: UUID): ArticleHighlightEntity?

    fun findByUserIdAndArticleIdOrderByCreatedAtAsc(userId: UUID, articleId: String): List<ArticleHighlightEntity>

    fun findByUserIdAndCreatedAtBetweenOrderByCreatedAtDesc(
        userId: UUID,
        from: Instant,
        to: Instant,
    ): List<ArticleHighlightEntity>

    interface NoteRow {
        val highlightId: UUID
        val articleId: String
        val quote: String
        val prefix: String?
        val suffix: String?
        val color: String
        val note: String?
        val createdAt: Instant
        val articleTitle: String
        val feedId: UUID
        val feedTitle: String?
        val publishedAt: Instant
    }

    @Query(
        """
        select h.id as highlightId, h.articleId as articleId, h.quote as quote, h.prefix as prefix,
               h.suffix as suffix, h.color as color, h.note as note, h.createdAt as createdAt,
               a.title as articleTitle, a.feedId as feedId, f.title as feedTitle, a.publishedAt as publishedAt
          from ArticleHighlightEntity h
          join ArticleEntity a on a.id = h.articleId
          left join FeedEntity f on f.id = a.feedId
         where h.userId = :userId
         order by h.createdAt desc
        """,
    )
    fun notesForUser(@Param("userId") userId: UUID): List<NoteRow>
}
