package timesupapi.notes
import org.springframework.data.domain.Pageable
import org.springframework.data.jpa.repository.JpaRepository
import java.util.UUID

interface UserNoteRepo : JpaRepository<UserNoteEntity, UUID> {
    fun findByUserIdAndArticleId(userId: UUID, articleId: String): UserNoteEntity?

    fun findByUserIdOrderByUpdatedAtDesc(userId: UUID, pageable: Pageable): List<UserNoteEntity>
}
