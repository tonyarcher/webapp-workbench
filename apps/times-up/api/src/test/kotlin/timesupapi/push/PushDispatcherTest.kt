package timesupapi.push

import com.fasterxml.jackson.databind.ObjectMapper
import org.junit.jupiter.api.Test
import org.mockito.kotlin.any
import org.mockito.kotlin.argumentCaptor
import org.mockito.kotlin.mock
import org.mockito.kotlin.never
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import org.springframework.data.domain.Sort
import timesupapi.alerts.AlertGroup
import timesupapi.alerts.AlertService
import timesupapi.articles.ArticleJson
import timesupapi.clusters.TopicClusterEntity
import timesupapi.clusters.TopicClusterRepo
import timesupapi.settings.UserSettingEntity
import timesupapi.settings.UserSettingRepo
import java.time.Instant
import java.util.UUID
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class PushDispatcherTest {
    private val subscriptions: PushSubscriptionRepo = mock()
    private val alertStates: PushAlertStateRepo = mock()
    private val clusterStates: PushClusterStateRepo = mock()
    private val clusters: TopicClusterRepo = mock()
    private val alerts: AlertService = mock()
    private val sender: PushSender = mock()
    private val settings: UserSettingRepo = mock()
    private val dispatcher = PushDispatcher(
        subscriptions,
        alertStates,
        clusterStates,
        clusters,
        alerts,
        sender,
        settings,
        ObjectMapper(),
    )

    private val userId = UUID.randomUUID()
    private val alertId = UUID.randomUUID()
    private val sub = PushSubscriptionEntity(userId = userId, endpoint = "https://push.example.com/s")
    private val noon = Instant.parse("2026-01-01T12:00:00Z")

    private fun hit(id: String) = ArticleJson(
        id = id,
        feedId = "f1",
        guid = id,
        title = "Story $id",
        published = 1L,
        fetchedAt = 1L,
        read = 0,
        starred = false,
        popularity = 0.0,
        hot = 0.0,
    )

    private fun alertGroup(hits: Int, push: Boolean = true) =
        AlertGroup(alertId.toString(), "Rust", "rust", push, (1..hits).map { hit("a$it") })

    private fun stubClusters(vararg rows: TopicClusterEntity) {
        whenever(clusters.findAll(any<Sort>())).thenReturn(rows.toList())
    }

    @Test
    fun noSubscriptionsMeansNoWork() {
        whenever(subscriptions.findByUserId(userId)).thenReturn(emptyList())

        val summary = dispatcher.dispatch(userId, noon)

        assertEquals(PushDispatchSummary(0, 0, 0), summary)
        verify(sender, never()).send(any(), any())
    }

    @Test
    fun alertGrowthSendsOnceAndAdvancesBaseline() {
        whenever(subscriptions.findByUserId(userId)).thenReturn(listOf(sub))
        whenever(alerts.forUser(userId)).thenReturn(listOf(alertGroup(3), alertGroup(5, push = false)))
        whenever(alertStates.findByUserId(userId)).thenReturn(
            listOf(PushAlertStateEntity(userId = userId, alertId = alertId, hitCount = 1)),
        )
        whenever(alertStates.findByUserIdAndAlertId(userId, alertId)).thenReturn(
            PushAlertStateEntity(userId = userId, alertId = alertId, hitCount = 1),
        )
        whenever(alertStates.save(any<PushAlertStateEntity>())).thenAnswer { it.arguments[0] }
        whenever(clusterStates.findByUserId(userId)).thenReturn(emptyList())
        stubClusters()
        whenever(sender.send(any(), any())).thenReturn(PushSendResult.SENT)

        val summary = dispatcher.dispatch(userId, noon)

        assertEquals(2, summary.alertNew)
        val payload = argumentCaptor<String>()
        verify(sender).send(any(), payload.capture())
        assertTrue(payload.firstValue.contains("2 new stories match your alerts."), payload.firstValue)
        assertTrue(payload.firstValue.contains("/alerts"), payload.firstValue)
    }

    @Test
    fun noGrowthSendsNothingAndUpstreamQuietWindowDefers() {
        whenever(subscriptions.findByUserId(userId)).thenReturn(listOf(sub))
        whenever(alerts.forUser(userId)).thenReturn(listOf(alertGroup(1)))
        whenever(alertStates.findByUserId(userId)).thenReturn(
            listOf(PushAlertStateEntity(userId = userId, alertId = alertId, hitCount = 1)),
        )
        whenever(
            settings.findByUserIdAndSettingKey(userId, "quiet-hours"),
        ).thenReturn(
            UserSettingEntity(
                userId = userId,
                settingKey = "quiet-hours",
                value = """{"enabled":true,"startMinute":0,"endMinute":1439,"timeZone":"UTC"}""",
            ),
        )

        val summary = dispatcher.dispatch(userId, noon)

        assertEquals(PushDispatchSummary(0, 0, 0), summary)
        verify(sender, never()).send(any(), any())
        verify(alertStates, never()).save(any<PushAlertStateEntity>())
    }

    @Test
    fun notificationsDisabledAdvancesBaselinesWithoutSending() {
        whenever(subscriptions.findByUserId(userId)).thenReturn(listOf(sub))
        whenever(alerts.forUser(userId)).thenReturn(listOf(alertGroup(3)))
        whenever(alertStates.findByUserId(userId)).thenReturn(emptyList())
        whenever(alertStates.save(any<PushAlertStateEntity>())).thenAnswer { it.arguments[0] }
        whenever(clusterStates.findByUserId(userId)).thenReturn(emptyList())
        stubClusters()
        whenever(settings.findByUserIdAndSettingKey(userId, "notifications-enabled")).thenReturn(
            UserSettingEntity(userId = userId, settingKey = "notifications-enabled", value = "false"),
        )

        val summary = dispatcher.dispatch(userId, noon)

        assertEquals(PushDispatchSummary(0, 0, 0), summary)
        verify(sender, never()).send(any(), any())
        verify(alertStates).save(any<PushAlertStateEntity>())
    }

    @Test
    fun malformedNotificationsSettingIsTreatedAsEnabled() {
        whenever(subscriptions.findByUserId(userId)).thenReturn(listOf(sub))
        whenever(alerts.forUser(userId)).thenReturn(listOf(alertGroup(2)))
        whenever(alertStates.findByUserId(userId)).thenReturn(emptyList())
        whenever(alertStates.findByUserIdAndAlertId(userId, alertId)).thenReturn(
            PushAlertStateEntity(userId = userId, alertId = alertId, hitCount = 0),
        )
        whenever(alertStates.save(any<PushAlertStateEntity>())).thenAnswer { it.arguments[0] }
        whenever(clusterStates.findByUserId(userId)).thenReturn(emptyList())
        stubClusters()
        whenever(settings.findByUserIdAndSettingKey(userId, "notifications-enabled")).thenReturn(
            UserSettingEntity(userId = userId, settingKey = "notifications-enabled", value = "junk"),
        )
        whenever(sender.send(any(), any())).thenReturn(PushSendResult.SENT)

        val summary = dispatcher.dispatch(userId, noon)

        assertEquals(2, summary.alertNew)
    }

    @Test
    fun clusterGrowthSendsAndGoneSubscriptionIsDeleted() {
        whenever(subscriptions.findByUserId(userId)).thenReturn(listOf(sub))
        whenever(alerts.forUser(userId)).thenReturn(emptyList())
        whenever(alertStates.findByUserId(userId)).thenReturn(emptyList())
        stubClusters(
            TopicClusterEntity(id = "c1", label = "Storm", memberCount = 7, growthRate = 0.5),
            TopicClusterEntity(id = "c2", label = "Old", memberCount = 30, growthRate = 0.1),
        )
        whenever(clusterStates.findByUserId(userId)).thenReturn(
            listOf(PushClusterStateEntity(userId = userId, clusterId = "c1", memberCount = 5)),
        )
        whenever(clusterStates.save(any<PushClusterStateEntity>())).thenAnswer { it.arguments[0] }
        whenever(sender.send(any(), any())).thenReturn(PushSendResult.GONE)

        val summary = dispatcher.dispatch(userId, noon)

        assertEquals(2, summary.clusterNew)
        verify(subscriptions).delete(sub)
        verify(clusterStates, never()).save(any<PushClusterStateEntity>())
    }

    @Test
    fun failedSendKeepsAlertBaselineForRetry() {
        whenever(subscriptions.findByUserId(userId)).thenReturn(listOf(sub))
        whenever(alerts.forUser(userId)).thenReturn(listOf(alertGroup(3)))
        whenever(alertStates.findByUserId(userId)).thenReturn(
            listOf(PushAlertStateEntity(userId = userId, alertId = alertId, hitCount = 1)),
        )
        stubClusters()
        whenever(clusterStates.findByUserId(userId)).thenReturn(emptyList())
        whenever(sender.send(any(), any())).thenReturn(PushSendResult.FAILED)

        val summary = dispatcher.dispatch(userId, noon)

        assertEquals(2, summary.alertNew)
        verify(alertStates, never()).save(any<PushAlertStateEntity>())
    }

    @Test
    fun seedBaselinesSavesCurrentCountsWithoutSending() {
        whenever(alerts.forUser(userId)).thenReturn(listOf(alertGroup(2)))
        whenever(alertStates.findByUserIdAndAlertId(userId, alertId)).thenReturn(null)
        whenever(alertStates.save(any<PushAlertStateEntity>())).thenAnswer { it.arguments[0] }
        stubClusters(TopicClusterEntity(id = "c9", label = "Big", memberCount = 9, growthRate = 1.0))
        whenever(clusterStates.findByUserIdAndClusterId(userId, "c9")).thenReturn(null)
        whenever(clusterStates.save(any<PushClusterStateEntity>())).thenAnswer { it.arguments[0] }

        dispatcher.seedBaselines(userId)

        verify(sender, never()).send(any(), any())
        val alertRow = argumentCaptor<PushAlertStateEntity>()
        verify(alertStates).save(alertRow.capture())
        assertEquals(2, alertRow.firstValue.hitCount)
    }

    @Test
    fun singularAlertGrowthUsesSingularCopy() {
        whenever(subscriptions.findByUserId(userId)).thenReturn(listOf(sub))
        whenever(alerts.forUser(userId)).thenReturn(listOf(alertGroup(2)))
        whenever(alertStates.findByUserId(userId)).thenReturn(
            listOf(PushAlertStateEntity(userId = userId, alertId = alertId, hitCount = 1)),
        )
        whenever(alertStates.findByUserIdAndAlertId(userId, alertId)).thenReturn(
            PushAlertStateEntity(userId = userId, alertId = alertId, hitCount = 1),
        )
        whenever(alertStates.save(any<PushAlertStateEntity>())).thenAnswer { it.arguments[0] }
        stubClusters()
        whenever(clusterStates.findByUserId(userId)).thenReturn(emptyList())
        whenever(sender.send(any(), any())).thenReturn(PushSendResult.SENT)

        dispatcher.dispatch(userId, noon)

        val payload = argumentCaptor<String>()
        verify(sender).send(any(), payload.capture())
        assertTrue(payload.firstValue.contains("1 new story matches your alerts."), payload.firstValue)
    }

    @Test
    fun singularClusterGrowthUsesSingularCopy() {
        whenever(subscriptions.findByUserId(userId)).thenReturn(listOf(sub))
        whenever(alerts.forUser(userId)).thenReturn(emptyList())
        whenever(alertStates.findByUserId(userId)).thenReturn(emptyList())
        stubClusters(TopicClusterEntity(id = "c1", label = "Storm", memberCount = 6, growthRate = 0.9))
        whenever(clusterStates.findByUserId(userId)).thenReturn(
            listOf(PushClusterStateEntity(userId = userId, clusterId = "c1", memberCount = 5)),
        )
        whenever(clusterStates.findByUserIdAndClusterId(userId, "c1")).thenReturn(
            PushClusterStateEntity(userId = userId, clusterId = "c1", memberCount = 5),
        )
        whenever(clusterStates.save(any<PushClusterStateEntity>())).thenAnswer { it.arguments[0] }
        whenever(sender.send(any(), any())).thenReturn(PushSendResult.SENT)

        dispatcher.dispatch(userId, noon)

        val payload = argumentCaptor<String>()
        verify(sender).send(any(), payload.capture())
        assertTrue(payload.firstValue.contains("1 breaking story is developing."), payload.firstValue)
    }

    @Test
    fun seedSkipsAlertIdsThatAreNotUuids() {
        whenever(alerts.forUser(userId)).thenReturn(
            listOf(AlertGroup("not-a-uuid", "Broken", "x", true, listOf(hit("a1")))),
        )
        stubClusters()

        dispatcher.seedBaselines(userId)

        verify(alertStates, never()).save(any<PushAlertStateEntity>())
    }

    @Test
    fun unchangedCountsSendNothing() {
        whenever(subscriptions.findByUserId(userId)).thenReturn(listOf(sub))
        whenever(alerts.forUser(userId)).thenReturn(listOf(alertGroup(2)))
        whenever(alertStates.findByUserId(userId)).thenReturn(
            listOf(PushAlertStateEntity(userId = userId, alertId = alertId, hitCount = 2)),
        )
        stubClusters(TopicClusterEntity(id = "c1", label = "Storm", memberCount = 6, growthRate = 0.9))
        whenever(clusterStates.findByUserId(userId)).thenReturn(
            listOf(PushClusterStateEntity(userId = userId, clusterId = "c1", memberCount = 6)),
        )

        val summary = dispatcher.dispatch(userId, noon)

        assertEquals(PushDispatchSummary(0, 0, 0), summary)
        verify(sender, never()).send(any(), any())
    }

    @Test
    fun growthNeverOffsetsShrinkAgainstGrowth() {
        assertEquals(1, growth(mapOf("a" to 5, "b" to 1), mapOf("a" to 4, "b" to 9)))
        assertEquals(3, growth(mapOf("x" to 3), emptyMap()))
    }
}
