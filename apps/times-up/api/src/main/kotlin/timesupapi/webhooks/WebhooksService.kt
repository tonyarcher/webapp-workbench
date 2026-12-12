package timesupapi.webhooks

import org.springframework.http.HttpStatus
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import timesupapi.boards.BoardRepo
import timesupapi.boards.boardId
import timesupapi.boards.ownedBoard
import timesupapi.platform.ApiException
import java.security.SecureRandom
import java.util.UUID

private val KNOWN_EVENTS: Set<String> = setOf(
    "board.entry_added",
    "board.entry_removed",
    "board.evidence_added",
    "alert.matched",
)
private const val MAX_URL_CHARS: Int = 2048
private const val SECRET_BYTES: Int = 32

/**
 * G3 webhook subscriptions. Secrets are generated server-side and returned
 * once at creation; deliveries fire from the board/alert paths through
 * WebhookDispatcher and retry from WebhookRetryScheduler.
 */
@Service
class WebhooksService(
    private val hooks: WebhookRepo,
    private val deliveries: WebhookDeliveryRepo,
    private val boards: BoardRepo,
) {
    fun list(userId: UUID): List<WebhookJson> =
        hooks.findByUserIdOrderByCreatedAtDesc(userId).map { it.toWebhookJson() }

    @Transactional
    fun create(userId: UUID, body: CreateWebhookBody): WebhookCreatedJson {
        val url = validatedUrl(body.url)
        val events = validatedEvents(body.events)
        val secret = body.secret?.trim()?.takeIf { it.isNotEmpty() } ?: newSecret()
        val saved = hooks.save(
            WebhookEntity(
                userId = userId,
                url = url,
                secret = secret,
                events = events.joinToString(","),
                boardId = validatedBoardId(userId, body.boardId),
            ),
        )
        return WebhookCreatedJson(saved.toWebhookJson(), secret)
    }

    @Transactional
    fun update(userId: UUID, id: UUID, body: UpdateWebhookBody): WebhookJson {
        val hook = owned(userId, id)
        body.url?.let { hook.url = validatedUrl(it) }
        body.events?.let { hook.events = validatedEvents(it).joinToString(",") }
        body.boardId?.let { hook.boardId = validatedBoardId(userId, it) }
        body.enabled?.let { hook.enabled = it }
        return hooks.save(hook).toWebhookJson()
    }

    @Transactional
    fun delete(userId: UUID, id: UUID) {
        val hook = owned(userId, id)
        deliveries.deleteAll(deliveries.findByWebhookIdOrderByCreatedAtDesc(id))
        hooks.delete(hook)
    }

    fun deliveryLog(userId: UUID, id: UUID): List<WebhookDeliveryJson> {
        owned(userId, id)
        return deliveries.findByWebhookIdOrderByCreatedAtDesc(id).map { it.toDeliveryJson() }
    }

    internal fun owned(userId: UUID, id: UUID): WebhookEntity =
        hooks.findByUserIdAndId(userId, id) ?: throw ApiException(HttpStatus.NOT_FOUND, "webhook not found")

    private fun validatedBoardId(userId: UUID, raw: String?): UUID? {
        val trimmed = raw?.trim()?.takeIf { it.isNotEmpty() } ?: return null
        return ownedBoard(boards, userId, boardId(trimmed)).id
    }

    private fun validatedUrl(raw: String): String {
        val url = raw.trim()
        if (url.isEmpty() || url.length > MAX_URL_CHARS) {
            throw ApiException(HttpStatus.BAD_REQUEST, "webhook url is required")
        }
        WebhookUrls.assertSafe(url)
        return url
    }

    private fun validatedEvents(raw: List<String>?): List<String> {
        val events = raw.orEmpty().map { it.trim() }.filter { it.isNotEmpty() }.distinct()
        if (events.isEmpty()) throw ApiException(HttpStatus.BAD_REQUEST, "at least one event is required")
        val unknown = events.firstOrNull { it !in KNOWN_EVENTS }
        if (unknown != null) throw ApiException(HttpStatus.BAD_REQUEST, "unknown event: $unknown")
        return events
    }

    private fun newSecret(): String {
        val bytes = ByteArray(SECRET_BYTES)
        SecureRandom().nextBytes(bytes)
        return bytes.joinToString("") { "%02x".format(it) }
    }
}

/** Webhook/delivery JSON mapping, kept out of WebhooksService (function ceiling). */
internal fun WebhookEntity.toWebhookJson(): WebhookJson = WebhookJson(
    id = id?.toString() ?: "",
    url = url,
    events = events.split(',').filter { it.isNotBlank() },
    boardId = boardId?.toString(),
    enabled = enabled,
    createdAt = createdAt.toEpochMilli(),
)

internal fun WebhookDeliveryEntity.toDeliveryJson(): WebhookDeliveryJson = WebhookDeliveryJson(
    id = id?.toString() ?: "",
    webhookId = webhookId.toString(),
    event = event,
    statusCode = statusCode,
    attempts = attempts,
    delivered = delivered,
    lastError = lastError,
    nextRetryAt = nextRetryAt?.toEpochMilli(),
    createdAt = createdAt.toEpochMilli(),
)
