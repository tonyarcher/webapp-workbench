package timesupapi.webhooks

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import org.mockito.kotlin.any
import org.mockito.kotlin.eq
import org.mockito.kotlin.mock
import org.mockito.kotlin.whenever
import timesupapi.boards.BoardEntity
import timesupapi.boards.BoardEntryEntity
import timesupapi.boards.BoardRepo
import timesupapi.boards.BoardWebhookEvents
import timesupapi.platform.ApiException
import java.time.Instant
import java.util.UUID

class WebhookEdgeCasesTest {
    private val sender: WebhookSender = mock()
    private val dispatcherMock: WebhookDispatcher = mock()
    private val dispatcher = WebhookDispatcher(sender)
    private val hooks: WebhookRepo = mock()
    private val deliveries: WebhookDeliveryRepo = mock()
    private val firing = WebhookFiringService(hooks, deliveries, dispatcherMock)
    private val boards: BoardRepo = mock()
    private val service = WebhooksService(hooks, deliveries, boards)

    private val uid: UUID = UUID.randomUUID()
    private val now: Instant = Instant.parse("2026-12-08T12:00:00Z")

    private fun hook(id: UUID? = UUID.randomUUID(), url: String = "https://hooks.example.com/x") =
        WebhookEntity(id = id, userId = uid, url = url, secret = "s", events = "board.entry_added")

    @Test
    fun dispatcherReturnsLastErrorAfterExhaustingRetriesOnIoFailure() {
        whenever(sender.post(any(), any(), any(), any())).thenAnswer { throw java.io.IOException("down") }
        val result = dispatcher.dispatch(hook(), "board.entry_added", "{}", now)
        assertEquals(false, result.delivered)
        assertEquals("IOException", result.lastError)
        assertEquals(0, result.statusCode)
    }

    @Test
    fun dispatcherFallsBackToRawPayloadOnMalformedJson() {
        whenever(sender.post(any(), any(), any(), any())).thenReturn(200)
        // Non-JSON payload exercises the envelope fallback branch.
        val result = dispatcher.dispatch(hook(), "board.entry_added", "not-json", now)
        assertEquals(true, result.delivered)
    }

    @Test
    fun dispatcherRejectsLocalAndPrivateHosts() {
        for (url in listOf(
            "http://localhost/hook",
            "http://printer.local/hook",
            "http://192.168.1.5/hook",
            "http://[::1]/hook",
            "http://10.0.0.9/hook",
        )) {
            val err = assertThrows(ApiException::class.java) {
                dispatcher.dispatch(hook(url = url), "board.entry_added", "{}", now)
            }
            assertEquals(org.springframework.http.HttpStatus.BAD_REQUEST, err.status)
        }
    }

    @Test
    fun nextRetryAtCapsAtMaxAttempts() {
        assertNull(dispatcher.nextRetryAt(now, 4))
        assertEquals(now.plusSeconds(30), dispatcher.nextRetryAt(now, 1))
        assertEquals(now.plusSeconds(120), dispatcher.nextRetryAt(now, 2))
        assertEquals(now.plusSeconds(480), dispatcher.nextRetryAt(now, 3))
    }

    @Test
    fun fireSkipsHookWithoutId() {
        val noId = hook(id = null)
        whenever(hooks.findByEnabledTrueAndEventsContaining("board.entry_added")).thenReturn(listOf(noId))
        firing.fire("board.entry_added", "{}", null, now)
        org.mockito.kotlin.verify(dispatcherMock, org.mockito.kotlin.never()).dispatch(any(), any(), any(), any())
    }

    @Test
    fun retryFailureReschedulesWithNextRetry() {
        val delivery =
            WebhookDeliveryEntity(
                webhookId = UUID.randomUUID(),
                event = "board.entry_added",
                attempts = 1,
                nextRetryAt = now,
            )
        whenever(deliveries.findByDeliveredFalseAndNextRetryAtLessThanEqual(now)).thenReturn(listOf(delivery))
        whenever(hooks.findById(delivery.webhookId)).thenReturn(java.util.Optional.of(hook(id = delivery.webhookId)))
        whenever(dispatcherMock.dispatch(any(), any(), any(), any())).thenReturn(DispatchResult(2, false, 500, "boom"))
        whenever(dispatcherMock.nextRetryAt(any(), any())).thenReturn(now.plusSeconds(480))
        whenever(deliveries.save(any<WebhookDeliveryEntity>())).thenAnswer { it.getArgument<WebhookDeliveryEntity>(0) }

        firing.retryDue(now)

        assertEquals(3, delivery.attempts)
        assertEquals(now.plusSeconds(480), delivery.nextRetryAt)
    }

    @Test
    private fun stubOwnedHook(): WebhookEntity {
        val id = UUID.randomUUID()
        val stored =
            WebhookEntity(
                id = id,
                userId = uid,
                url = "https://old.example/x",
                secret = "old",
                events = "alert.matched",
            )
        whenever(hooks.findByUserIdAndId(uid, id)).thenReturn(stored)
        whenever(hooks.save(any<WebhookEntity>())).thenAnswer { it.getArgument<WebhookEntity>(0) }
        return stored
    }

    @Test
    fun serviceUpdateAllFields() {
        val boardId = UUID.randomUUID()
        whenever(
            boards.findByUserIdAndId(uid, boardId),
        ).thenReturn(BoardEntity(id = boardId, userId = uid, title = "B"))
        val stored = stubOwnedHook()
        val updated = service.update(
            uid,
            stored.id!!,
            UpdateWebhookBody(
                url = "https://new.example/y",
                events = listOf("board.entry_added"),
                boardId = boardId.toString(),
                enabled = false,
            ),
        )

        assertEquals("https://new.example/y", updated.url)
        assertEquals(listOf("board.entry_added"), updated.events)
        assertEquals(boardId.toString(), updated.boardId)
        assertEquals(false, updated.enabled)
    }

    @Test
    fun serviceCreateWithExplicitSecretTrimsIt() {
        whenever(hooks.save(any<WebhookEntity>())).thenAnswer { it.getArgument<WebhookEntity>(0) }

        val created = service.create(
            uid,
            CreateWebhookBody(url = "https://h.example/x", events = listOf("alert.matched"), secret = " mine "),
        )

        assertEquals("mine", created.secret)
    }

    @Test
    fun boardEventsFireWithNodePayloads() {
        val firingSvc: WebhookFiringService = mock()
        val events = BoardWebhookEvents(firingSvc)
        val board = BoardEntity(id = UUID.randomUUID(), userId = uid, title = "Board")
        val row = BoardEntryEntity(boardId = board.id!!, articleId = "a1")

        events.entryAdded(board, row)
        events.entryRemoved(board, "a1")

        org.mockito.kotlin.verify(firingSvc).fire(eq("board.entry_added"), any(), eq(board.id.toString()), any())
        org.mockito.kotlin.verify(firingSvc).fire(eq("board.entry_removed"), any(), eq(board.id.toString()), any())
    }

    @Test
    fun dispatcherRejectsMalformedAndInternalHosts() {
        for (url in listOf("http://[::1", "https://host.internal/hook", "ftp://hooks.example.com/x")) {
            val err = assertThrows(ApiException::class.java) {
                dispatcher.dispatch(hook(url = url), "board.entry_added", "{}", now)
            }
            assertEquals(org.springframework.http.HttpStatus.BAD_REQUEST, err.status)
        }
    }

    @Test
    fun serviceEdgeBranches() {
        // null secret -> generated; null events -> rejected; over-long url -> rejected
        whenever(hooks.save(any<WebhookEntity>())).thenAnswer { it.getArgument<WebhookEntity>(0) }
        val generated = service.create(
            uid,
            CreateWebhookBody(url = "https://h.example/x", events = listOf("alert.matched"), secret = " "),
        )
        assertEquals(64, generated.secret.length)
        val nullEvents = assertThrows(ApiException::class.java) {
            service.create(uid, CreateWebhookBody(url = "https://h.example/x", events = null))
        }
        assertEquals(org.springframework.http.HttpStatus.BAD_REQUEST, nullEvents.status)
        val longUrl = assertThrows(ApiException::class.java) {
            service.create(
                uid,
                CreateWebhookBody(url = "https://h.example/" + "x".repeat(2100), events = listOf("alert.matched")),
            )
        }
        assertEquals(org.springframework.http.HttpStatus.BAD_REQUEST, longUrl.status)
    }

    @Test
    fun deliveryLogMapsNullablesAndNullIds() {
        val id = UUID.randomUUID()
        val noId = WebhookEntity(userId = uid, url = "https://h.example/x", secret = "s", events = "alert.matched")
        whenever(hooks.findByUserIdAndId(uid, id)).thenReturn(noId)
        val delivery = WebhookDeliveryEntity(
            webhookId = id,
            event = "alert.matched",
            statusCode = null,
            attempts = 2,
            delivered = false,
            lastError = null,
            nextRetryAt = null,
        )
        whenever(deliveries.findByWebhookIdOrderByCreatedAtDesc(id)).thenReturn(listOf(delivery))

        val log = service.deliveryLog(uid, id)

        assertEquals(1, log.size)
        assertEquals("", log[0].id)
        assertNull(log[0].statusCode)
        assertNull(log[0].nextRetryAt)
        assertEquals("", noId.toWebhookJson().id)
    }

    @Test
    fun updateWithNoFieldsKeepsStoredValues() {
        val id = UUID.randomUUID()
        val boardId = UUID.randomUUID()
        val stored =
            WebhookEntity(
                id = id,
                userId = uid,
                url = "https://old.example/x",
                secret = "old",
                events = "alert.matched",
                boardId = boardId,
                enabled = true,
            )
        whenever(hooks.findByUserIdAndId(uid, id)).thenReturn(stored)
        whenever(hooks.save(any<WebhookEntity>())).thenAnswer { it.getArgument<WebhookEntity>(0) }

        val updated = service.update(uid, id, UpdateWebhookBody())

        assertEquals("https://old.example/x", updated.url)
        assertEquals(boardId.toString(), updated.boardId)
        assertEquals(true, updated.enabled)
    }

    @Test
    fun dispatcherWithNullHookIdUsesEventAsEventId() {
        whenever(sender.post(any(), any(), any(), any())).thenReturn(200)
        var capturedEventId = ""
        whenever(sender.post(any(), any(), any(), any())).thenAnswer { invocation ->
            capturedEventId = invocation.getArgument<String>(3)
            200
        }

        val result = dispatcher.dispatch(hook().apply { id = null }, "board.entry_added", "{}", now)

        assertEquals(true, result.delivered)
        assertEquals("board.entry_added", capturedEventId)
    }
}
