package timesupapi.push

import org.springframework.data.jpa.repository.JpaRepository
import java.time.LocalDate
import java.util.UUID

interface BriefingDeliveryRepo : JpaRepository<BriefingDeliveryEntity, UUID> {
    fun existsByUserIdAndSlotDateAndSlotKind(userId: UUID, slotDate: LocalDate, slotKind: String): Boolean

    fun countByUserIdAndSlotDate(userId: UUID, slotDate: LocalDate): Long
}
