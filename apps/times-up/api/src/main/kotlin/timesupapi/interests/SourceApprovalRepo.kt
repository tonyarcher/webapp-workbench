package timesupapi.interests

import org.springframework.data.jpa.repository.JpaRepository
import java.util.UUID

interface SourceApprovalRepo : JpaRepository<SourceApprovalEntity, UUID> {
    fun findByUserIdAndId(userId: UUID, id: UUID): SourceApprovalEntity?
}
