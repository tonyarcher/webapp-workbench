package timesupapi.webhooks

import org.junit.jupiter.api.Test
import org.mockito.kotlin.any
import org.mockito.kotlin.eq
import org.mockito.kotlin.mock
import org.mockito.kotlin.never
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import java.time.Instant
import java.util.UUID

class WebhookFiringServiceTest {
    private val hooks: WebhookRepo = mock()
    private val deliveries: WebhookDeliveryRepo = mock()
    private val dispatcher: WebhookDispatcher = mock()
    private val firing = WebhookFiringService(hooks, deliveries, dispatcher)

    private val now: Instant = Instant.parse("2026-12-08T12:00:00Z")

    private fun hook(boardId: UUID? = null, enabled: Boolean = true) = WebhookEntity(
        id = UUID.randomUUID(),
        userId = UUID.randomUUID(),
        url = "https://hooks.example.com/x",
        secret = "s",
        events = "board.entry_added",
        boardId = boardId,
        enabled = enabled,
    )

    @Test
    fun fireFiltersByEventSubscriptionAndBoardScope() {
        val wantedBoard = UUID.randomUUID()
        val wanted = hook(boardId = wantedBoard)
        val otherBoard = hook(boardId = UUID.randomUUID())
        val unscoped = hook(boardId = null)
        val wrongEvent = hook(boardId = wantedBoard).apply { events = "alert.matched" }
        whenever(hooks.findByEnabledTrueAndEventsContaining("board.entry_added"))
            .thenReturn(listOf(wanted, otherBoard, unscoped, wrongEvent))
        whenever(dispatcher.dispatch(any(), any(), any(), any())).thenReturn(DispatchResult(1, true, 200, null))
        whenever(deliveries.save(any<WebhookDeliveryEntity>())).thenAnswer { it.getArgument<WebhookDeliveryEntity>(0) }

        firing.fire("board.entry_added", "{}", boardId = wantedBoard.toString(), now = now)

        verify(dispatcher).dispatch(eq(wanted), any(), any(), any())
        verify(dispatcher).dispatch(eq(unscoped), any(), any(), any())
        verify(dispatcher, never()).dispatch(eq(otherBoard), any(), any(), any())
        verify(dispatcher, never()).dispatch(eq(wrongEvent), any(), any(), any())
    }

    @Test
    fun fireRecordsFailureWithRetrySchedule() {
        val target = hook()
        whenever(hooks.findByEnabledTrueAndEventsContaining("board.entry_added")).thenReturn(listOf(target))
        whenever(dispatcher.dispatch(any(), any(), any(), any())).thenReturn(DispatchResult(4, false, 500, "boom"))
        whenever(dispatcher.nextRetryAt(any(), any())).thenReturn(now.plusSeconds(240))
        var saved: WebhookDeliveryEntity? = null
        whenever(deliveries.save(any<WebhookDeliveryEntity>())).thenAnswer {
            saved = it.getArgument<WebhookDeliveryEntity>(0)
            saved!!
        }

        firing.fire("board.entry_added", "{}", now = now)

        org.junit.jupiter.api.Assertions.assertEquals(false, saved?.delivered)
        org.junit.jupiter.api.Assertions.assertEquals(now.plusSeconds(240), saved?.nextRetryAt)
    }

    @Test
    fun schedulerTickSurvivesAndStops() {
        val scheduler = WebhookRetryScheduler(firing)
        whenever(deliveries.findByDeliveredFalseAndNextRetryAtLessThanEqual(any())).thenThrow(
            org.springframework.dao.DataIntegrityViolationException("db"),
        )
        scheduler.tick(now)
        scheduler.stop()
        scheduler.tick(now)
        // scheduled entry point delegates to tick(now)
        whenever(deliveries.findByDeliveredFalseAndNextRetryAtLessThanEqual(any())).thenReturn(emptyList())
        val fresh = WebhookRetryScheduler(firing)
        fresh.tick()
    }
}
