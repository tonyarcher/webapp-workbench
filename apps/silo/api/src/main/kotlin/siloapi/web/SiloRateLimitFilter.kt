package siloapi.web

import jakarta.servlet.FilterChain
import jakarta.servlet.http.HttpServletRequest
import jakarta.servlet.http.HttpServletResponse
import org.springframework.http.HttpStatus
import org.springframework.stereotype.Component
import org.springframework.web.filter.OncePerRequestFilter
import java.time.Instant
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicInteger

private const val WINDOW_SECONDS = 60L

@Component
class SiloRateLimitFilter : OncePerRequestFilter() {
    internal var limitPerMinute: Int = 120
    private val buckets = ConcurrentHashMap<String, Window>()

    override fun doFilterInternal(
        request: HttpServletRequest,
        response: HttpServletResponse,
        filterChain: FilterChain,
    ) {
        val path = request.requestURI ?: ""
        if (path == "/healthz" || path == "/readyz" || path == "/capabilities") {
            filterChain.doFilter(request, response)
            return
        }
        val key = request.getHeader("X-Silo-Token")?.takeIf { it.isNotBlank() } ?: (request.remoteAddr ?: "anon")
        val now = Instant.now().epochSecond
        val window = buckets.computeIfAbsent(key) { Window(now, AtomicInteger(0)) }
        val count = window.count(now)
        if (count > limitPerMinute) {
            response.status = HttpStatus.TOO_MANY_REQUESTS.value()
            response.setHeader("Retry-After", WINDOW_SECONDS.toString())
            response.contentType = "application/json"
            response.writer.write("""{"error":"rate limited"}""")
            return
        }
        filterChain.doFilter(request, response)
    }

    private class Window(@Volatile var start: Long, val hits: AtomicInteger) {
        @Synchronized
        fun count(now: Long): Int {
            if (now - start >= WINDOW_SECONDS) {
                start = now
                hits.set(0)
            }
            return hits.incrementAndGet()
        }
    }
}
