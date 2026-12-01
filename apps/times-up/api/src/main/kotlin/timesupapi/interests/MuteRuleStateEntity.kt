package timesupapi.interests

import jakarta.persistence.Column
import jakarta.persistence.Entity
import jakarta.persistence.Id
import jakarta.persistence.Table
import java.time.Instant
import java.util.UUID

@Entity
@Table(name = "mute_rule_state")
class MuteRuleStateEntity(
    @Id
    @Column(name = "user_id")
    var userId: UUID = UUID.randomUUID(),
    @Column(name = "version", nullable = false)
    var version: Long = 0,
    @Column(name = "updated_at", nullable = false)
    var updatedAt: Instant = Instant.now(),
)
