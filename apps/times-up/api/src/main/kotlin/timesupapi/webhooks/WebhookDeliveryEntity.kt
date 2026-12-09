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
@Table(name = "webhook_deliveries")
class WebhookDeliveryEntity(
    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    var id: UUID? = null,
    @Column(name = "webhook_id", nullable = false)
    var webhookId: UUID = UUID(0, 0),
    @Column(nullable = false)
    var event: String = "",
    @Column(name = "status_code")
    var statusCode: Int? = null,
    @Column(nullable = false)
    var attempts: Int = 0,
    @Column(nullable = false)
    var delivered: Boolean = false,
    @Column(name = "last_error", length = 500)
    var lastError: String? = null,
    @Column(name = "next_retry_at")
    var nextRetryAt: Instant? = null,
    @Column(name = "created_at")
    var createdAt: Instant = Instant.now(),
    @Column(name = "updated_at")
    var updatedAt: Instant = Instant.now(),
)
