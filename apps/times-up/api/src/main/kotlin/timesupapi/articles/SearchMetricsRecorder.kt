package timesupapi.articles

import org.springframework.stereotype.Component
import org.springframework.transaction.annotation.Transactional
import org.springframework.transaction.interceptor.TransactionAspectSupport
import org.springframework.transaction.support.TransactionSynchronizationManager
import timesupapi.usage.FeatureUsageRepo
import java.time.Clock
import java.time.LocalDate
import java.time.ZoneOffset

private const val LT50_MS = 50L
private const val LT100_MS = 100L
private const val LT200_MS = 200L
private const val LT500_MS = 500L

/** Q8 aggregate search counters (Q2 rules): counts and latency buckets only, never query text. */
@Component
class SearchMetricsRecorder(private val usage: FeatureUsageRepo) {
    internal var clock: Clock = Clock.systemUTC()

    /**
     * Record one search in a single transaction: increments commit or roll
     * back together, so a mid-sequence failure cannot drift the counters.
     * Never throws into the search path.
     */
    @Transactional
    fun record(search: ParsedSearchQuery, windowHit: Boolean, elapsedMs: Long) {
        try {
            val day = LocalDate.now(clock.withZone(ZoneOffset.UTC))
            usage.increment("search.count", day, 1)
            usage.increment(latencyBucketFeature(elapsedMs), day, 1)
            val op = if (search.hasAnyOperator() || search.operators.headlineOnly) "operator" else "plain"
            usage.increment("search.op." + op, day, 1)
            if (windowHit) usage.increment("search.window_hit", day, 1)
        } catch (@Suppress("TooGenericExceptionCaught") err: Exception) {
            if (TransactionSynchronizationManager.isSynchronizationActive()) {
                TransactionAspectSupport.currentTransactionStatus().setRollbackOnly()
            }
            timesupapi.platform.log.log(
                "times-up-api",
                "warn",
                "search metrics record failed",
                mapOf("error" to err.javaClass.simpleName),
            )
        }
    }
}

internal fun latencyBucketFeature(elapsedMs: Long): String = when {
    elapsedMs < LT50_MS -> "search.latency.lt50"
    elapsedMs < LT100_MS -> "search.latency.lt100"
    elapsedMs < LT200_MS -> "search.latency.lt200"
    elapsedMs < LT500_MS -> "search.latency.lt500"
    else -> "search.latency.ge500"
}
