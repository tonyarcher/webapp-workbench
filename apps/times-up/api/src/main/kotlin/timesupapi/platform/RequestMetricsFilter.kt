package timesupapi.platform

import jakarta.servlet.FilterChain
import jakarta.servlet.http.HttpServletRequest
import jakarta.servlet.http.HttpServletResponse
import org.springframework.beans.factory.ObjectProvider
import org.springframework.stereotype.Component
import org.springframework.web.filter.OncePerRequestFilter
import org.springframework.web.servlet.HandlerMapping
import timesupapi.platform.log.log
import timesupapi.usage.FeatureUsageRepo
import java.time.Clock
import java.time.LocalDate
import java.time.ZoneOffset

private const val NS_PER_MS = 1_000_000L
private const val STATUS_CLASS_DIVISOR = 100
private const val STATUS_CLASS_3XX = 3
private const val STATUS_CLASS_4XX = 4
private const val LT50_MS = 50L
private const val LT100_MS = 100L
private const val LT200_MS = 200L
private const val LT500_MS = 500L
private const val MAX_ROUTE_FEATURE_CHARS = 80

/**
 * Q10 request counters into feature_usage (Q2 rules): per-status-class totals,
 * per-route-template totals, and latency buckets. Route templates never carry
 * ids or query strings. Best-effort: metrics must never break a request.
 */
@Component
class RequestMetricsFilter(private val usageProvider: ObjectProvider<FeatureUsageRepo>) : OncePerRequestFilter() {
    internal var clock: Clock = Clock.systemUTC()

    override fun doFilterInternal(request: HttpServletRequest, response: HttpServletResponse, chain: FilterChain) {
        val started = System.nanoTime()
        try {
            chain.doFilter(request, response)
        } finally {
            record(request, response.status, (System.nanoTime() - started) / NS_PER_MS)
        }
    }

    private fun record(request: HttpServletRequest, status: Int, elapsedMs: Long) {
        val path = request.requestURI ?: return
        if (path.startsWith("/actuator") || path == "/healthz" || path == "/readyz") return
        val usage = usageProvider.ifAvailable ?: return
        try {
            val day = LocalDate.now(clock.withZone(ZoneOffset.UTC))
            val statusClass = statusClassOf(status)
            usage.increment("http.req." + statusClass, day, 1)
            val route = routeFeature(request)
            if (route != null) usage.increment("http.route." + route + "." + statusClass, day, 1)
            usage.increment(httpLatencyFeature(elapsedMs), day, 1)
        } catch (@Suppress("TooGenericExceptionCaught") err: Exception) {
            log(
                "times-up-api",
                "warn",
                "request metrics record failed",
                mapOf("error" to err.javaClass.simpleName),
            )
        }
    }

    private fun routeFeature(request: HttpServletRequest): String? {
        val template = request.getAttribute(HandlerMapping.BEST_MATCHING_PATTERN_ATTRIBUTE) as? String
            ?: return null
        return sanitizeRouteTemplate(template)
    }
}

internal fun statusClassOf(status: Int): String = when (status / STATUS_CLASS_DIVISOR) {
    1 -> "1xx"
    2 -> "2xx"
    STATUS_CLASS_3XX -> "3xx"
    STATUS_CLASS_4XX -> "4xx"
    else -> "5xx"
}

internal fun httpLatencyFeature(elapsedMs: Long): String = when {
    elapsedMs < LT50_MS -> "http.latency.lt50"
    elapsedMs < LT100_MS -> "http.latency.lt100"
    elapsedMs < LT200_MS -> "http.latency.lt200"
    elapsedMs < LT500_MS -> "http.latency.lt500"
    else -> "http.latency.ge500"
}

/** "/articles/{id}" -> "articles.id"; bounded, fixed alphabet, no ids. */
internal fun sanitizeRouteTemplate(template: String): String? {
    val cleaned = template.lowercase()
        .replace("{", "")
        .replace("}", "")
        .replace("*", "any")
        .replace("/", ".")
        .replace("-", "_")
        .trim('.')
    return cleaned.take(MAX_ROUTE_FEATURE_CHARS).takeIf { it.isNotBlank() }
}
