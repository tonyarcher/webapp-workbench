package timesupapi.push

import jakarta.persistence.Column
import jakarta.persistence.Entity
import jakarta.persistence.GeneratedValue
import jakarta.persistence.GenerationType
import jakarta.persistence.Id
import jakarta.persistence.Table
import jakarta.persistence.UniqueConstraint
import java.time.Instant
import java.time.LocalDate
import java.util.UUID

@Entity
@Table(
    name = "briefing_deliveries",
    uniqueConstraints = [UniqueConstraint(columnNames = ["user_id", "slot_date", "slot_kind"])],
)
class BriefingDeliveryEntity(
    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    var id: UUID? = null,
    @Column(name = "user_id", nullable = false)
    var userId: UUID = UUID(0, 0),
    @Column(name = "slot_date", nullable = false)
    var slotDate: LocalDate = LocalDate.now(),
    @Column(name = "slot_kind", nullable = false)
    var slotKind: String = "",
    @Column(name = "edition_id")
    var editionId: UUID? = null,
    @Column(name = "created_at")
    var createdAt: Instant = Instant.now(),
)
