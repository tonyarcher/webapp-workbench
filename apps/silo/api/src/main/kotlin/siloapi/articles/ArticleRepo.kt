package siloapi.articles

import org.springframework.data.domain.Pageable
import org.springframework.data.jpa.repository.JpaRepository
import java.util.UUID

interface ArticleRepo : JpaRepository<ArticleEntity, String> {
    fun findByFeedIdOrderByPublishedAtDesc(feedId: UUID, pageable: Pageable): List<ArticleEntity>
}
