package timesupapi.push

import timesupapi.usage.FeatureUsageRepo
import java.time.LocalDate
import java.time.ZoneOffset

/**
 * Q9 aggregate push-delivery counters (Q2 rules): daily sent/gone/failed
 * totals in feature_usage. Best-effort: a counter failure never breaks delivery.
 */
internal fun recordPushOutcomes(usage: FeatureUsageRepo?, sent: Int, gone: Int, failed: Int) {
    if (usage == null) return
    val day = LocalDate.now(ZoneOffset.UTC)
    try {
        if (sent > 0) usage.increment("push.sent", day, sent.toLong())
        if (gone > 0) usage.increment("push.gone", day, gone.toLong())
        if (failed > 0) usage.increment("push.failed", day, failed.toLong())
    } catch (@Suppress("TooGenericExceptionCaught") err: Exception) {
        timesupapi.platform.log.log(
            "times-up-api",
            "warn",
            "push outcome record failed",
            mapOf("error" to err.javaClass.simpleName),
        )
    }
}
