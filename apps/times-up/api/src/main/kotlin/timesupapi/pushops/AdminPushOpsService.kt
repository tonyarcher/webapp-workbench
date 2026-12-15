package timesupapi.pushops

import com.fasterxml.jackson.databind.ObjectMapper
import org.springframework.http.HttpStatus
import org.springframework.stereotype.Service
import timesupapi.alerts.AlertService
import timesupapi.platform.ApiException
import timesupapi.policy.AuditService
import timesupapi.push.BriefingDeliveryRepo
import timesupapi.push.PushAlertStateRepo
import timesupapi.push.PushClusterStateRepo
import timesupapi.push.PushDispatcher
import timesupapi.push.PushPayloads
import timesupapi.push.PushSendResult
import timesupapi.push.PushSender
import timesupapi.push.PushSubscriptionRepo
import timesupapi.push.QuietHoursPolicy
import timesupapi.push.growth
import timesupapi.push.notificationsEnabled
import timesupapi.push.recordPushOutcomes
import timesupapi.settings.UserSettingRepo
import timesupapi.usage.FeatureUsageRepo
import java.net.URI
import java.time.Clock
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset
import java.util.UUID

private const val USAGE_WINDOW_DAYS = 29L

data class PlatformCountJson(val platform: String, val count: Long)

data class AlertOpsJson(
    val id: String,
    val title: String,
    val pushEnabled: Boolean,
    val hitCount: Int,
    val deliveredBaseline: Int,
)

data class QuietReadbackJson(
    val enabled: Boolean,
    val startMinute: Int,
    val endMinute: Int,
    val zoneId: String?,
    val currentlyQuiet: Boolean,
)

data class AdminPushOpsJson(
    val subscriptionTotal: Long,
    val subscriptionUsers: Int,
    val subscriptionsByPlatform: List<PlatformCountJson>,
    val operatorSubscriptions: Int,
    val sent30d: Long,
    val gone30d: Long,
    val failed30d: Long,
    val briefingsToday: Long,
    val pendingAlerts: Int,
    val pendingClusters: Int,
    val alerts: List<AlertOpsJson>,
    val notificationsEnabled: Boolean,
    val quietHours: QuietReadbackJson,
)

data class PushTestSendJson(val subscriptions: Int, val sent: Int, val gone: Int, val failed: Int)

/**
 * Q9 notification operations: aggregate subscription/delivery state, the
 * operator's own alert baselines and quiet-hours read-back, and an
 * operator-scoped test send. Aggregates only — endpoints, tokens, and
 * device identifiers never leave this service.
 */
@Service
class AdminPushOpsService(
    private val subscriptions: PushSubscriptionRepo,
    private val alertStates: PushAlertStateRepo,
    private val clusterStates: PushClusterStateRepo,
    private val deliveries: BriefingDeliveryRepo,
    private val alerts: AlertService,
    private val dispatcher: PushDispatcher,
    private val sender: PushSender,
    private val settings: UserSettingRepo,
    private val usage: FeatureUsageRepo,
    private val audit: AuditService,
    private val mapper: ObjectMapper,
) {
    internal var clock: Clock = Clock.systemUTC()

    fun ops(userId: UUID): AdminPushOpsJson {
        val now = clock.instant()
        val today = LocalDate.now(clock.withZone(ZoneOffset.UTC))
        val totals = pushTotals(today)
        return AdminPushOpsJson(
            subscriptionTotal = subscriptions.count(),
            subscriptionUsers = subscriptions.distinctUserIds().size,
            subscriptionsByPlatform = platformCounts(),
            operatorSubscriptions = subscriptions.findByUserId(userId).size,
            sent30d = totals["push.sent"] ?: 0L,
            gone30d = totals["push.gone"] ?: 0L,
            failed30d = totals["push.failed"] ?: 0L,
            briefingsToday = deliveries.countByUserIdAndSlotDate(userId, today),
            pendingAlerts = pendingAlerts(userId),
            pendingClusters = pendingClusters(userId),
            alerts = alertRows(userId),
            notificationsEnabled = notificationsEnabled(settings, mapper, userId),
            quietHours = quietReadback(userId, now),
        )
    }

    /** Test push to the operator's own subscriptions only. Never broadcast. */
    fun testSend(userId: UUID): PushTestSendJson {
        val subs = subscriptions.findByUserId(userId)
        if (subs.isEmpty()) {
            throw ApiException(HttpStatus.BAD_REQUEST, "no push subscription for the operator")
        }
        val payload = PushPayloads.test(mapper)
        var sent = 0
        var gone = 0
        var failed = 0
        for (sub in subs) {
            when (sender.send(sub, payload)) {
                PushSendResult.SENT -> sent++

                PushSendResult.GONE -> {
                    gone++
                    subscriptions.delete(sub)
                }

                PushSendResult.FAILED -> failed++
            }
        }
        recordPushOutcomes(usage, sent, gone, failed)
        audit.record(userId, "admin.push.testSend", "subs=${subs.size} sent=$sent gone=$gone failed=$failed")
        return PushTestSendJson(subs.size, sent, gone, failed)
    }

    private fun quietReadback(userId: UUID, now: Instant): QuietReadbackJson {
        val window = QuietHoursPolicy.parse(
            settings.findByUserIdAndSettingKey(userId, "quiet-hours")?.value,
            mapper,
        )
        return QuietReadbackJson(
            window.enabled,
            window.startMinute,
            window.endMinute,
            window.zoneId,
            QuietHoursPolicy.isQuiet(now, window),
        )
    }

    private fun pushTotals(today: LocalDate): Map<String, Long> {
        val from = today.minusDays(USAGE_WINDOW_DAYS)
        return usage.findByDayBetweenOrderByDayAscFeatureAsc(from, today)
            .filter { it.feature.startsWith("push.") }
            .groupingBy { it.feature }
            .fold(0L) { acc, row -> acc + row.count }
    }

    private fun platformCounts(): List<PlatformCountJson> = subscriptions.findAll()
        .groupingBy { platformOf(it.endpoint) }
        .eachCount()
        .entries
        .sortedWith(compareByDescending<Map.Entry<String, Int>> { it.value }.thenBy { it.key })
        .map { PlatformCountJson(it.key, it.value.toLong()) }

    private fun alertRows(userId: UUID): List<AlertOpsJson> {
        val baselines = alertStates.findByUserId(userId).associate { it.alertId.toString() to it.hitCount }
        return alerts.forUser(userId).map { group ->
            AlertOpsJson(
                group.id,
                group.title,
                group.alertPush,
                group.hits.size,
                baselines[group.id] ?: 0,
            )
        }
    }

    private fun pendingAlerts(userId: UUID): Int {
        val baselines = alertStates.findByUserId(userId).associate { it.alertId.toString() to it.hitCount }
        return growth(dispatcher.currentAlertCounts(userId), baselines)
    }

    private fun pendingClusters(userId: UUID): Int {
        val baselines = clusterStates.findByUserId(userId).associate { it.clusterId to it.memberCount }
        return growth(dispatcher.currentClusterCounts(), baselines)
    }
}

internal fun platformOf(endpoint: String): String {
    val host = runCatching { URI(endpoint).host }.getOrNull()?.lowercase().orEmpty()
    return when {
        host.contains("fcm.googleapis") -> "chrome/android"
        host.contains("mozilla") -> "firefox"
        host.contains("apple") -> "apple"
        else -> "other"
    }
}
