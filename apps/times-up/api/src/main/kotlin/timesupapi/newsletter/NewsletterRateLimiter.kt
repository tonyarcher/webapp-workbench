package timesupapi.newsletter

import org.springframework.http.HttpStatus
import org.springframework.stereotype.Component
import timesupapi.platform.ApiException
import java.time.Duration
import java.time.Instant
import java.util.concurrent.ConcurrentHashMap

private const val MAX_PER_HOUR = 30
private const val RATE_WINDOW_HOURS = 1L

/** Per-token hourly cap on the public inbound surface. In-memory by design:
 *  a restart resets the window, which is acceptable for a forwarding bridge. */
@Component
class NewsletterRateLimiter {
    internal var clock: () -> Instant = { Instant.now() }
    private val hits = ConcurrentHashMap<String, MutableList<Instant>>()

    fun check(key: String) {
        val now = clock()
        val bucket = hits.computeIfAbsent(key) { mutableListOf() }
        synchronized(bucket) {
            bucket.removeAll { Duration.between(it, now) > Duration.ofHours(RATE_WINDOW_HOURS) }
            if (bucket.size >= MAX_PER_HOUR) throw ApiException(HttpStatus.TOO_MANY_REQUESTS, "rate limit exceeded")
            bucket.add(now)
        }
    }
}
