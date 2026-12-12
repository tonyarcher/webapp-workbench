package timesupapi.webhooks

import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import java.time.Instant
import java.util.UUID

private const val RETRY_BATCH: Int = 25

/**
 * G3 webhook firing + scheduled retries. Kept apart from WebhooksService
 * (subscription CRUD) so board/alert call sites depend on the narrower
 * firing surface.
 */
@Service
class WebhookFiringService(
    private val hooks: WebhookRepo,
    private val deliveries: WebhookDeliveryRepo,
    private val dispatcher: WebhookDispatcher,
) {
    fun fire(event: String, payloadJson: String, boardId: String? = null, now: Instant = Instant.now()) {
        val targets = hooks.findByEnabledTrueAndEventsContaining(event)
            .filter { it.events.split(',').contains(event) }
            .filter { boardId == null || it.boardId == null || it.boardId.toString() == boardId }
        for (hook in targets) {
            val hookId = hook.id ?: continue
            // One bad hook must never abort the event (or the board write
            // that fired it): record its failure and keep going.
            val result = try {
                dispatcher.dispatch(hook, event, payloadJson, now)
            } catch (e: timesupapi.platform.ApiException) {
                DispatchResult(0, false, e.status.value(), e.javaClass.simpleName)
            } catch (e: java.io.IOException) {
                DispatchResult(0, false, 0, e.javaClass.simpleName)
            }
            record(hookId, event, result, now)
        }
    }

    @Transactional
    fun retryDue(now: Instant) {
        for (delivery in deliveries.findByDeliveredFalseAndNextRetryAtLessThanEqual(now).take(RETRY_BATCH)) {
            retryOne(delivery, now)
        }
    }

    private fun retryOne(delivery: WebhookDeliveryEntity, now: Instant) {
        val hook = hooks.findById(delivery.webhookId).orElse(null) ?: return
        if (!hook.enabled) {
            delivery.nextRetryAt = null
            delivery.updatedAt = now
            deliveries.save(delivery)
            return
        }
        val result = dispatcher.dispatch(hook, delivery.event, "{}", now)
        delivery.attempts += result.attempts
        delivery.statusCode = result.statusCode
        delivery.delivered = result.delivered
        delivery.nextRetryAt = if (result.delivered) null else dispatcher.nextRetryAt(now, delivery.attempts)
        delivery.updatedAt = now
        deliveries.save(delivery)
    }

    private fun record(hookId: UUID, event: String, result: DispatchResult, now: Instant) {
        deliveries.save(
            WebhookDeliveryEntity(
                webhookId = hookId,
                event = event,
                statusCode = result.statusCode,
                attempts = result.attempts,
                delivered = result.delivered,
                nextRetryAt = if (result.delivered) null else dispatcher.nextRetryAt(now, result.attempts),
                createdAt = now,
                updatedAt = now,
            ),
        )
    }
}
