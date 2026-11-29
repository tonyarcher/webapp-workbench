package timesupapi.interests

import org.springframework.data.jpa.repository.JpaRepository
import java.util.UUID

interface InterestActionLogRepo : JpaRepository<InterestActionLogEntity, UUID> {
    fun findTop50ByUserIdOrderByCreatedAtDesc(userId: UUID): List<InterestActionLogEntity>
}
