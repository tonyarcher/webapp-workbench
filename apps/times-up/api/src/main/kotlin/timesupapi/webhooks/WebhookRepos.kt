package timesupapi.webhooks

import org.springframework.data.jpa.repository.JpaRepository
import java.time.Instant
import java.util.UUID

interface WebhookRepo : JpaRepository<WebhookEntity, UUID> {
    fun findByUserIdOrderByCreatedAtDesc(userId: UUID): List<WebhookEntity>
    fun findByUserIdAndId(userId: UUID, id: UUID): WebhookEntity?
    fun findByEnabledTrueAndEventsContaining(event: String): List<WebhookEntity>
}

interface WebhookDeliveryRepo : JpaRepository<WebhookDeliveryEntity, UUID> {
    fun findByWebhookIdOrderByCreatedAtDesc(webhookId: UUID): List<WebhookDeliveryEntity>
    fun findByDeliveredFalseAndNextRetryAtLessThanEqual(now: Instant): List<WebhookDeliveryEntity>
    fun findByWebhookIdAndEventAndCreatedAtAfter(
        webhookId: UUID,
        event: String,
        since: Instant,
    ): List<WebhookDeliveryEntity>
}
