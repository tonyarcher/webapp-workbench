package timesupapi.entities
import org.springframework.data.jpa.repository.JpaRepository
import java.util.UUID

interface EntityMuteRepo : JpaRepository<EntityMuteEntity, EntityMuteId> {
    fun findByUserId(userId: UUID): List<EntityMuteEntity>
}
