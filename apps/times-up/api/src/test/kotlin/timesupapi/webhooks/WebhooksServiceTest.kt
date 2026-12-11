package timesupapi.webhooks

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import org.mockito.kotlin.any
import org.mockito.kotlin.mock
import org.mockito.kotlin.whenever
import timesupapi.boards.BoardRepo
import timesupapi.platform.ApiException
import java.time.Instant
import java.util.UUID

class WebhooksServiceTest {
    private val hooks: WebhookRepo = mock()
    private val deliveries: WebhookDeliveryRepo = mock()
    private val dispatcher: WebhookDispatcher = mock()
    private val boards: BoardRepo = mock()
    private val service = WebhooksService(hooks, deliveries, boards)
    private val firing = WebhookFiringService(hooks, deliveries, dispatcher)

    private val uid: UUID = UUID.randomUUID()
    private val hookId: UUID = UUID.randomUUID()

    private fun stored(enabled: Boolean = true, events: String = "board.entry_added") = WebhookEntity(
        id = hookId,
        userId = uid,
        url = "https://hooks.example.com/x",
        secret = "s",
        events = events,
        enabled = enabled,
    )

    @Test
    fun createTrimsAndDefaultsSecret() {
        whenever(hooks.save(any<WebhookEntity>())).thenAnswer { it.getArgument<WebhookEntity>(0) }
        val created = service.create(
            uid,
            CreateWebhookBody(url = " https://hooks.example.com/x ", events = listOf(" board.entry_added ")),
        )
        assertEquals("https://hooks.example.com/x", created.webhook.url)
        assertEquals(64, created.secret.length)
    }

    @Test
    fun createRejectsInvalidOrUnownedBoardId() {
        val badUuid = assertThrows(ApiException::class.java) {
            service.create(
                uid,
                CreateWebhookBody(
                    url = "https://hooks.example.com/x",
                    events = listOf("board.entry_added"),
                    boardId = "b1",
                ),
            )
        }
        assertEquals(org.springframework.http.HttpStatus.BAD_REQUEST, badUuid.status)
        val unowned = assertThrows(ApiException::class.java) {
            service.create(
                uid,
                CreateWebhookBody(
                    url = "https://hooks.example.com/x",
                    events = listOf("board.entry_added"),
                    boardId = UUID.randomUUID().toString(),
                ),
            )
        }
        assertEquals(org.springframework.http.HttpStatus.NOT_FOUND, unowned.status)
    }

    @Test
    fun createRejectsBlankUrlUnknownEventAndEmptyEvents() {
        val blank = assertThrows(ApiException::class.java) {
            service.create(uid, CreateWebhookBody(url = " ", events = listOf("board.entry_added")))
        }
        assertEquals(org.springframework.http.HttpStatus.BAD_REQUEST, blank.status)
        val unknown = assertThrows(ApiException::class.java) {
            service.create(uid, CreateWebhookBody(url = "https://h.example/x", events = listOf("nope")))
        }
        assertEquals(org.springframework.http.HttpStatus.BAD_REQUEST, unknown.status)
        val empty = assertThrows(ApiException::class.java) {
            service.create(uid, CreateWebhookBody(url = "https://h.example/x", events = emptyList()))
        }
        assertEquals(org.springframework.http.HttpStatus.BAD_REQUEST, empty.status)
    }

    @Test
    fun updateDeleteAndLogEnforceOwnership() {
        whenever(hooks.findByUserIdAndId(uid, hookId)).thenReturn(stored())
        whenever(hooks.save(any<WebhookEntity>())).thenAnswer { it.getArgument<WebhookEntity>(0) }
        whenever(deliveries.findByWebhookIdOrderByCreatedAtDesc(hookId)).thenReturn(emptyList())

        val updated = service.update(uid, hookId, UpdateWebhookBody(enabled = false, boardId = " "))
        assertEquals(false, updated.enabled)
        assertNull(updated.boardId)
        service.delete(uid, hookId)
        assertEquals(0, service.deliveryLog(uid, hookId).size)
        val missing = assertThrows(ApiException::class.java) {
            whenever(hooks.findByUserIdAndId(uid, hookId)).thenReturn(null)
            service.update(uid, hookId, UpdateWebhookBody(enabled = true))
        }
        assertEquals(org.springframework.http.HttpStatus.NOT_FOUND, missing.status)
    }

    @Test
    fun fireRecordsDeliveryAndRetrySuccessClearsSchedule() {
        val now = Instant.parse("2026-12-08T12:00:00Z")
        whenever(hooks.findByEnabledTrueAndEventsContaining("board.entry_added")).thenReturn(listOf(stored()))
        whenever(dispatcher.dispatch(any(), any(), any(), any())).thenReturn(DispatchResult(1, true, 200, null))
        whenever(deliveries.save(any<WebhookDeliveryEntity>())).thenAnswer { it.getArgument<WebhookDeliveryEntity>(0) }

        firing.fire("board.entry_added", "{}", null, now)

        val delivery =
            WebhookDeliveryEntity(
                webhookId = hookId,
                event = "board.entry_added",
                attempts = 1,
                delivered = false,
                nextRetryAt = now,
            )
        whenever(deliveries.findByDeliveredFalseAndNextRetryAtLessThanEqual(now)).thenReturn(listOf(delivery))
        whenever(hooks.findById(hookId)).thenReturn(java.util.Optional.of(stored()))
        whenever(dispatcher.dispatch(any(), any(), any(), any())).thenReturn(DispatchResult(1, true, 200, null))

        firing.retryDue(now)

        assertEquals(true, delivery.delivered)
        assertNull(delivery.nextRetryAt)
    }

    @Test
    fun retrySkipsDisabledAndMissingHooks() {
        val now = Instant.parse("2026-12-08T12:00:00Z")
        val disabledDelivery =
            WebhookDeliveryEntity(webhookId = UUID.randomUUID(), event = "board.entry_added", nextRetryAt = now)
        val missingDelivery =
            WebhookDeliveryEntity(webhookId = UUID.randomUUID(), event = "board.entry_added", nextRetryAt = now)
        whenever(
            deliveries.findByDeliveredFalseAndNextRetryAtLessThanEqual(now),
        ).thenReturn(listOf(disabledDelivery, missingDelivery))
        whenever(hooks.findById(disabledDelivery.webhookId)).thenReturn(java.util.Optional.of(stored(enabled = false)))
        whenever(hooks.findById(missingDelivery.webhookId)).thenReturn(java.util.Optional.empty())
        whenever(deliveries.save(any<WebhookDeliveryEntity>())).thenAnswer { it.getArgument<WebhookDeliveryEntity>(0) }

        firing.retryDue(now)

        assertNull(disabledDelivery.nextRetryAt)
    }

    @Test
    fun schedulerTickStopsAndSurvivesFailures() {
        val scheduler = WebhookRetryScheduler(firing)
        val now = Instant.parse("2026-12-08T12:00:00Z")
        whenever(deliveries.findByDeliveredFalseAndNextRetryAtLessThanEqual(any())).thenThrow(
            org.springframework.dao.DataIntegrityViolationException("db"),
        )
        scheduler.tick(now)
        scheduler.stop()
        scheduler.tick(now)
    }
}
