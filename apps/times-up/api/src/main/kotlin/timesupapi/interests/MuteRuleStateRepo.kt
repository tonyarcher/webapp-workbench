package timesupapi.interests

import org.springframework.data.jpa.repository.JpaRepository
import java.util.UUID

interface MuteRuleStateRepo : JpaRepository<MuteRuleStateEntity, UUID> {
    fun findByUserId(userId: UUID): MuteRuleStateEntity?
}
