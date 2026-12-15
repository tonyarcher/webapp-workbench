package timesupapi.push
import com.fasterxml.jackson.databind.ObjectMapper
import org.springframework.data.domain.Sort
import org.springframework.stereotype.Service
import timesupapi.alerts.AlertService
import timesupapi.clusters.TopicClusterRepo
import timesupapi.settings.UserSettingRepo
import timesupapi.usage.FeatureUsageRepo
import java.time.Instant
import java.util.UUID

/** Mirrors the client's breaking-cluster bars (cluster-alerts.ts). */
internal const val BREAKING_MIN_MEMBERS = 5
internal const val BREAKING_MIN_GROWTH = 0.25
private const val CLUSTER_FETCH_LIMIT = 100
private const val SETTING_NOTIFICATIONS_ENABLED = "notifications-enabled"

data class PushDispatchSummary(val alertNew: Int, val clusterNew: Int, val sent: Int)

/**
 * Server delivery half for keyword alerts (F1) and breaking clusters (F3).
 *
 * Baselines mirror the client pollers: hit counts per alert and member counts
 * per breaking cluster. Growth since the baseline becomes one collapsed
 * notification per kind (the tag collapses repeats in the browser). Quiet
 * hours defer without advancing baselines. Payloads carry counts and the
 * app's own /alerts route only — never article text, titles, or URLs.
 */
@Service
class PushDispatcher(
    private val subscriptions: PushSubscriptionRepo,
    private val alertStates: PushAlertStateRepo,
    private val clusterStates: PushClusterStateRepo,
    private val clusters: TopicClusterRepo,
    private val alerts: AlertService,
    private val sender: PushSender,
    private val settings: UserSettingRepo,
    private val mapper: ObjectMapper,
    private val usage: FeatureUsageRepo? = null,
) {
    fun seedBaselines(userId: UUID) {
        saveAlertCounts(userId, currentAlertCounts(userId))
        saveClusterCounts(userId, currentClusterCounts())
    }

    fun dispatch(userId: UUID, now: Instant): PushDispatchSummary {
        val subs = subscriptions.findByUserId(userId)
        if (subs.isEmpty()) return PushDispatchSummary(0, 0, 0)
        if (!notificationsEnabled(settings, mapper, userId)) {
            // Master switch off: advance baselines silently so re-enabling
            // does not burst-notify everything that arrived while off.
            saveAlertCounts(userId, currentAlertCounts(userId))
            saveClusterCounts(userId, currentClusterCounts())
            return PushDispatchSummary(0, 0, 0)
        }
        if (QuietHoursPolicy.isQuiet(now, quietWindow(userId))) return PushDispatchSummary(0, 0, 0)
        val alertNew = growthAlerts(userId, subs)
        val clusterNew = growthClusters(userId, subs)
        return PushDispatchSummary(alertNew, clusterNew, 0)
    }

    private fun growthAlerts(userId: UUID, subs: List<PushSubscriptionEntity>): Int {
        val current = currentAlertCounts(userId)
        val fresh = growth(current, alertStates.findByUserId(userId).associate { it.alertId.toString() to it.hitCount })
        if (fresh > 0 && deliver(subs, PushPayloads.alerts(fresh, mapper))) saveAlertCounts(userId, current)
        return fresh
    }

    private fun growthClusters(userId: UUID, subs: List<PushSubscriptionEntity>): Int {
        val current = currentClusterCounts()
        val previous = clusterStates.findByUserId(userId).associate { it.clusterId to it.memberCount }
        val fresh = growth(current, previous)
        if (fresh > 0 && deliver(subs, PushPayloads.clusters(fresh, mapper))) saveClusterCounts(userId, current)
        return fresh
    }

    /** True when at least one live subscription accepted the push. */
    private fun deliver(subs: List<PushSubscriptionEntity>, payloadJson: String): Boolean {
        var sent = 0
        var gone = 0
        var failed = 0
        for (sub in subs) {
            when (sender.send(sub, payloadJson)) {
                PushSendResult.SENT -> sent++

                PushSendResult.GONE -> {
                    gone++
                    subscriptions.delete(sub)
                }

                PushSendResult.FAILED -> failed++
            }
        }
        recordPushOutcomes(usage, sent, gone, failed)
        return sent > 0
    }

    internal fun currentAlertCounts(userId: UUID): Map<String, Int> = alerts.forUser(userId)
        .filter { it.alertPush }
        .associate { it.id to it.hits.size }

    internal fun currentClusterCounts(): Map<String, Int> = clusters.findAll(Sort.by(Sort.Direction.DESC, "growthRate"))
        .take(CLUSTER_FETCH_LIMIT)
        .filter { it.memberCount >= BREAKING_MIN_MEMBERS && it.growthRate >= BREAKING_MIN_GROWTH }
        .associate { it.id to it.memberCount }

    private fun saveAlertCounts(userId: UUID, counts: Map<String, Int>) {
        for ((id, count) in counts) {
            val alertId = runCatching { UUID.fromString(id) }.getOrNull() ?: continue
            val row =
                alertStates.findByUserIdAndAlertId(userId, alertId)
                    ?: PushAlertStateEntity(userId = userId, alertId = alertId)
            row.hitCount = count
            alertStates.save(row)
        }
    }

    private fun saveClusterCounts(userId: UUID, counts: Map<String, Int>) {
        for ((id, count) in counts) {
            val row =
                clusterStates.findByUserIdAndClusterId(userId, id)
                    ?: PushClusterStateEntity(userId = userId, clusterId = id)
            row.memberCount = count
            clusterStates.save(row)
        }
    }

    private fun quietWindow(userId: UUID): QuietWindow =
        QuietHoursPolicy.parse(settings.findByUserIdAndSettingKey(userId, "quiet-hours")?.value, mapper)
}

internal fun notificationsEnabled(settings: UserSettingRepo, mapper: ObjectMapper, userId: UUID): Boolean {
    val raw = settings.findByUserIdAndSettingKey(userId, SETTING_NOTIFICATIONS_ENABLED)?.value ?: return true
    return runCatching { mapper.readTree(raw).asBoolean(true) }.getOrDefault(true)
}
