package timesupapi.readingpage

import org.springframework.data.jpa.repository.JpaRepository
import java.util.UUID

interface PublishedPageRepo : JpaRepository<PublishedPageEntity, UUID> {
    fun existsBySlug(slug: String): Boolean
    fun findBySlug(slug: String): PublishedPageEntity?
    fun findByUserIdOrderByCreatedAtDesc(userId: UUID): List<PublishedPageEntity>
}
