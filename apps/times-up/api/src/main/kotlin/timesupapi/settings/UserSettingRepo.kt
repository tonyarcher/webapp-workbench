package timesupapi.settings
import org.springframework.data.jpa.repository.JpaRepository
import java.util.UUID

interface UserSettingRepo : JpaRepository<UserSettingEntity, UUID> {
    fun findByUserId(userId: UUID): List<UserSettingEntity>
    fun findByUserIdAndSettingKey(userId: UUID, settingKey: String): UserSettingEntity?
}
