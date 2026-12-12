package userapi.persist

import org.springframework.data.jpa.repository.JpaRepository
import java.util.UUID

interface AppAccessRepo : JpaRepository<AppAccessEntity, UUID> {
    fun findByUserIdAndApp(userId: UUID, app: String): AppAccessEntity?
}
