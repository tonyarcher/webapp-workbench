package timesupapi.interests

import jakarta.persistence.Column
import jakarta.persistence.Entity
import jakarta.persistence.GeneratedValue
import jakarta.persistence.GenerationType
import jakarta.persistence.Id
import jakarta.persistence.Table
import java.time.Instant
import java.util.UUID

@Entity
@Table(name = "interest_action_log")
class InterestActionLogEntity(
    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    var id: UUID? = null,
    @Column(name = "user_id", nullable = false)
    var userId: UUID = UUID.randomUUID(),
    @Column(nullable = false, length = 16)
    var kind: String = "resolution",
    @Column(nullable = false, length = 16)
    var state: String = "done",
    @Column(nullable = false)
    var processed: Int = 0,
    @Column(nullable = false)
    var total: Int = 0,
    @Column(name = "duration_ms", nullable = false)
    var durationMs: Long = 0,
    @Column(name = "created_at", nullable = false)
    var createdAt: Instant = Instant.now(),
)
