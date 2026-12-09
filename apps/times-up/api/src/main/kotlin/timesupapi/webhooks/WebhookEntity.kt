package timesupapi.webhooks

import jakarta.persistence.Column
import jakarta.persistence.Entity
import jakarta.persistence.GeneratedValue
import jakarta.persistence.GenerationType
import jakarta.persistence.Id
import jakarta.persistence.Table
import java.time.Instant
import java.util.UUID

@Entity
@Table(name = "webhooks")
class WebhookEntity(
    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    var id: UUID? = null,
    @Column(name = "user_id", nullable = false)
    var userId: UUID = UUID(0, 0),
    @Column(nullable = false)
    var url: String = "",
    @Column(nullable = false)
    var secret: String = "",
    @Column(nullable = false)
    var events: String = "",
    @Column(name = "board_id")
    var boardId: String? = null,
    @Column(nullable = false)
    var enabled: Boolean = true,
    @Column(name = "created_at")
    var createdAt: Instant = Instant.now(),
)
