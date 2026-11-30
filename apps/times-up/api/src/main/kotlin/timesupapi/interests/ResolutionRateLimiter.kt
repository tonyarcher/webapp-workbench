package timesupapi.interests

import java.time.Instant

private data class ResolutionWindow(var startedAtMs: Long, var count: Int)

/** Fixed-window per-host and hourly caps plus a global minimum request delay. */
internal class ResolutionRateLimiter(
    private val now: () -> Instant,
    private val minDelayMs: Long,
    private val hostWindowMs: Long,
    private val hostMax: Int,
    private val hourWindowMs: Long = 3_600_000L,
    private val hourMax: Int = 600,
) {
    private var lastRequestAt: Instant? = null
    private val hostWindows = mutableMapOf<String, ResolutionWindow>()
    private var hourWindow = ResolutionWindow(0L, 0)
    private val cap = hostMax.coerceAtLeast(1)
    private val hourlyCap = hourMax.coerceAtLeast(1)

    fun delayMs(host: String, at: Instant): Long {
        val atMs = at.toEpochMilli()
        val globalDelay = lastRequestAt?.let { minDelayMs - (atMs - it.toEpochMilli()) } ?: 0L
        hostWindows.entries.removeIf { atMs - it.value.startedAtMs >= hostWindowMs }
        val hostWindow = hostWindows.getOrPut(host) { ResolutionWindow(atMs, 0) }
        val hostDelay = if (hostWindow.count >= cap) hostWindowMs - (atMs - hostWindow.startedAtMs) else 0L
        if (atMs - hourWindow.startedAtMs >= hourWindowMs) hourWindow = ResolutionWindow(atMs, 0)
        val hourDelay = if (hourWindow.count >= hourlyCap) hourWindowMs - (atMs - hourWindow.startedAtMs) else 0L
        return maxOf(0L, globalDelay, hostDelay, hourDelay)
    }

    fun tryAcquire(host: String, at: Instant): Boolean {
        if (delayMs(host, at) > 0L) return false
        lastRequestAt = at
        hostWindows.getValue(host).count += 1
        hourWindow.count += 1
        return true
    }
}
