package timesupapi.pushops

import com.fasterxml.jackson.databind.ObjectMapper
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.extension.ExtendWith
import org.mockito.Mock
import org.mockito.junit.jupiter.MockitoExtension
import org.mockito.kotlin.any
import org.mockito.kotlin.eq
import org.mockito.kotlin.mock
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import timesupapi.alerts.AlertGroup
import timesupapi.alerts.AlertService
import timesupapi.articles.ArticleJson
import timesupapi.platform.ApiException
import timesupapi.policy.AuditService
import timesupapi.push.BriefingDeliveryRepo
import timesupapi.push.PushAlertStateEntity
import timesupapi.push.PushAlertStateRepo
import timesupapi.push.PushClusterStateRepo
import timesupapi.push.PushDispatcher
import timesupapi.push.PushSendResult
import timesupapi.push.PushSender
import timesupapi.push.PushSubscriptionEntity
import timesupapi.push.PushSubscriptionRepo
import timesupapi.settings.UserSettingRepo
import timesupapi.usage.FeatureUsageEntity
import timesupapi.usage.FeatureUsageRepo
import java.time.LocalDate
import java.util.UUID
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

@ExtendWith(MockitoExtension::class)
class AdminPushOpsServiceTest {
    @Mock lateinit var subscriptions: PushSubscriptionRepo

    @Mock lateinit var alertStates: PushAlertStateRepo

    @Mock lateinit var clusterStates: PushClusterStateRepo

    @Mock lateinit var deliveries: BriefingDeliveryRepo

    @Mock lateinit var alerts: AlertService

    @Mock lateinit var dispatcher: PushDispatcher

    @Mock lateinit var sender: PushSender

    @Mock lateinit var settings: UserSettingRepo

    @Mock lateinit var usage: FeatureUsageRepo

    @Mock lateinit var audit: AuditService

    private val service by lazy {
        AdminPushOpsService(
            subscriptions, alertStates, clusterStates, deliveries, alerts, dispatcher,
            sender, settings, usage, audit, ObjectMapper(),
        )
    }
    private val userId = UUID.randomUUID()
    private val alertId = UUID.randomUUID()
    private val day: LocalDate = LocalDate.of(2026, 12, 14)

    private fun sub(host: String) = PushSubscriptionEntity(
        userId = userId,
        endpoint = "https://$host/push/1",
        p256dh = "k",
        auth = "a",
    )

    private fun stubOps() {
        whenever(subscriptions.count()).thenReturn(3L)
        whenever(subscriptions.distinctUserIds()).thenReturn(listOf(userId, UUID.randomUUID()))
        whenever(subscriptions.findAll()).thenReturn(
            listOf(
                sub("fcm.googleapis.com"),
                sub("updates.push.services.mozilla.com"),
                sub("web.push.apple.com"),
            ),
        )
        whenever(subscriptions.findByUserId(userId)).thenReturn(listOf(sub("fcm.googleapis.com")))
        whenever(deliveries.countByUserIdAndSlotDate(eq(userId), any<LocalDate>())).thenReturn(1L)
        whenever(alertStates.findByUserId(userId)).thenReturn(
            listOf(PushAlertStateEntity(userId = userId, alertId = alertId, hitCount = 3)),
        )
        whenever(clusterStates.findByUserId(userId)).thenReturn(emptyList())
        whenever(dispatcher.currentAlertCounts(userId))
            .thenReturn(mapOf(alertId.toString() to 5))
        whenever(dispatcher.currentClusterCounts()).thenReturn(mapOf("c1" to 7))
        whenever(settings.findByUserIdAndSettingKey(eq(userId), any<String>())).thenReturn(null)
    }

    private fun stubUsageRows() {
        whenever(usage.findByDayBetweenOrderByDayAscFeatureAsc(any<LocalDate>(), any<LocalDate>())).thenReturn(
            listOf(
                FeatureUsageEntity(feature = "push.sent", day = day, count = 10),
                FeatureUsageEntity(feature = "push.failed", day = day, count = 2),
                FeatureUsageEntity(feature = "search.count", day = day, count = 99),
            ),
        )
    }

    @Test
    fun opsProjectsSubscriptionsDeliveriesPendingAndAlerts() {
        stubOps()
        stubUsageRows()
        whenever(alerts.forUser(userId)).thenReturn(
            listOf(
                AlertGroup(alertId.toString(), "Rust", "rust", true, listOf(mock<ArticleJson>(), mock())),
            ),
        )

        val ops = service.ops(userId)

        assertEquals(3L, ops.subscriptionTotal)
        assertEquals(2, ops.subscriptionUsers)
        assertEquals(3, ops.subscriptionsByPlatform.size)
        assertEquals(10L, ops.sent30d)
        assertEquals(2L, ops.failed30d)
        assertEquals(0L, ops.gone30d)
        assertEquals(1L, ops.briefingsToday)
        assertEquals(2, ops.pendingAlerts)
        assertEquals(7, ops.pendingClusters)
        assertEquals(3, ops.alerts.single().deliveredBaseline)
        assertEquals(true, ops.notificationsEnabled)
        assertEquals(false, ops.quietHours.enabled)
    }

    @Test
    fun testSendDeliversToOperatorSubsAndAudits() {
        val mine = sub("fcm.googleapis.com")
        val gone = sub("updates.push.services.mozilla.com")
        whenever(subscriptions.findByUserId(userId)).thenReturn(listOf(mine, gone))
        whenever(sender.send(eq(mine), any<String>())).thenReturn(PushSendResult.SENT)
        whenever(sender.send(eq(gone), any<String>())).thenReturn(PushSendResult.GONE)

        val result = service.testSend(userId)

        assertEquals(2, result.subscriptions)
        assertEquals(1, result.sent)
        assertEquals(1, result.gone)
        assertEquals(0, result.failed)
        verify(subscriptions).delete(eq(gone))
        verify(audit).record(
            eq(userId),
            eq("admin.push.testSend"),
            eq("subs=2 sent=1 gone=1 failed=0"),
        )
    }

    @Test
    fun testSendWithoutOperatorSubscriptionIsRejected() {
        whenever(subscriptions.findByUserId(userId)).thenReturn(emptyList())
        assertFailsWith<ApiException> { service.testSend(userId) }
    }

    @Test
    fun platformClassification() {
        assertEquals("firefox", platformOf("https://updates.push.services.mozilla.com/p"))
        assertEquals("apple", platformOf("https://web.push.apple.com/p"))
        assertEquals("other", platformOf("https://example.com/p"))
        assertEquals("other", platformOf("not a url"))
    }
}
