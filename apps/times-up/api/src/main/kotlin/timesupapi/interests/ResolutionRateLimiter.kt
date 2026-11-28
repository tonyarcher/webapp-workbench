package timesupapi.interests

import java.time.Instant

/** Fixed-window per-host cap plus a global minimum delay between requests. */
internal class ResolutionRateLimiter(
    private val now: () -> Instant,
    private val minDelayMs: Long,
    private val hostWindowMs: Long,
    private val hostMax: Int,
) {
    private var lastRequestAt: Instant? = null
    private val hostRequests = mutableMapOf<String, ArrayDeque<Instant>>()
    private val cap = hostMax.coerceAtLeast(1)

    fun delayMs(host: String, at: Instant): Long {
        val globalDelay = lastRequestAt?.let { minDelayMs - (at.toEpochMilli() - it.toEpochMilli()) } ?: 0L
        val times = hostRequests[host].orEmpty().filter { at.toEpochMilli() - it.toEpochMilli() < hostWindowMs }
        hostRequests[host] = ArrayDeque(times)
        val hostDelay = if (times.size >= cap) {
            hostWindowMs - (at.toEpochMilli() - times.first().toEpochMilli())
        } else {
            0L
        }
        return maxOf(0L, globalDelay, hostDelay)
    }

    fun tryAcquire(host: String, at: Instant): Boolean {
        if (delayMs(host, at) > 0L) return false
        lastRequestAt = at
        hostRequests.getOrPut(host) { ArrayDeque() }.addLast(at)
        return true
    }
}
