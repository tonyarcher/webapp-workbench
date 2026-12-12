package eightballapi.persist

import org.springframework.data.jpa.repository.JpaRepository
import java.util.UUID

interface UserSettingsRepo : JpaRepository<UserSettingsEntity, UUID> {
    fun findByUserId(userId: UUID): UserSettingsEntity?
}
