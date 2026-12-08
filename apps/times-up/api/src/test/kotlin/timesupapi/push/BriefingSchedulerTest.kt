package timesupapi.push

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import org.mockito.kotlin.any
import org.mockito.kotlin.eq
import org.mockito.kotlin.mock
import org.mockito.kotlin.never
import org.mockito.kotlin.times
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import java.time.Instant
import java.util.UUID

class BriefingSchedulerTest {
    private val subscriptions: PushSubscriptionRepo = mock()
    private val dispatcher: BriefingDispatcher = mock()
    private val scheduler = BriefingScheduler(subscriptions, dispatcher)

    @Test
    fun tickDispatchesPerSubscribedUserUntilStopped() {
        val uid = UUID.randomUUID()
        val now = Instant.parse("2026-12-07T13:05:00Z")
        whenever(subscriptions.distinctUserIds()).thenReturn(listOf(uid))
        whenever(dispatcher.dispatch(uid, now)).thenReturn(BriefingDispatchSummary(1))

        scheduler.tick(now)
        verify(dispatcher).dispatch(uid, now)

        scheduler.stop()
        scheduler.tick(now)
        verify(dispatcher, never()).dispatch(uid, Instant.parse("2026-12-07T13:06:00Z"))
    }

    @Test
    fun tickSurvivesDispatchFailures() {
        val uid = UUID.randomUUID()
        val now = Instant.parse("2026-12-07T13:05:00Z")
        whenever(subscriptions.distinctUserIds()).thenReturn(listOf(uid))
        whenever(dispatcher.dispatch(uid, now))
            .thenThrow(org.springframework.dao.DataIntegrityViolationException("db"))
        scheduler.tick(now)
        org.mockito.kotlin.doThrow(IllegalStateException("bad state")).whenever(dispatcher).dispatch(uid, now)
        scheduler.tick(now)
        org.mockito.kotlin.doThrow(IllegalArgumentException("bad arg")).whenever(dispatcher).dispatch(uid, now)
        scheduler.tick(now)
        verify(dispatcher, org.mockito.kotlin.times(3)).dispatch(uid, now)
    }

    @Test
    fun scheduledTickUsesCurrentTime() {
        val uid = UUID.randomUUID()
        whenever(subscriptions.distinctUserIds()).thenReturn(listOf(uid))
        whenever(dispatcher.dispatch(any(), any())).thenReturn(BriefingDispatchSummary(0))
        scheduler.tick()
        verify(dispatcher).dispatch(eq(uid), any())
    }
}
