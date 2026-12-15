package timesupapi.platform

import jakarta.servlet.FilterChain
import jakarta.servlet.http.HttpServletRequest
import jakarta.servlet.http.HttpServletResponse
import org.junit.jupiter.api.Test
import org.mockito.kotlin.any
import org.mockito.kotlin.eq
import org.mockito.kotlin.mock
import org.mockito.kotlin.never
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import org.springframework.web.servlet.HandlerMapping
import timesupapi.usage.FeatureUsageRepo
import java.time.LocalDate
import kotlin.test.assertEquals

class RequestMetricsFilterTest {
    private val usage: FeatureUsageRepo = mock()
    private val usageProvider: org.springframework.beans.factory.ObjectProvider<FeatureUsageRepo> = mock()
    private val filter = RequestMetricsFilter(usageProvider)

    @Test
    fun sanitizeRouteTemplateStripsIdsAndBraces() {
        assertEquals("articles.id", sanitizeRouteTemplate("/articles/{id}"))
        assertEquals("admin.audit.timeline", sanitizeRouteTemplate("/admin/audit/timeline"))
        assertEquals("2xx", statusClassOf(201))
        assertEquals("5xx", statusClassOf(503))
    }

    @Test
    fun recordsStatusRouteAndLatencyForNormalRequest() {
        whenever(usageProvider.ifAvailable).thenReturn(usage)
        val request: HttpServletRequest = mock()
        val response: HttpServletResponse = mock()
        val chain: FilterChain = mock()
        whenever(request.requestURI).thenReturn("/articles/123")
        whenever(request.getAttribute(HandlerMapping.BEST_MATCHING_PATTERN_ATTRIBUTE))
            .thenReturn("/articles/{id}")
        whenever(response.status).thenReturn(201)

        filter.doFilter(request, response, chain)

        val day = LocalDate.now(filter.clock.withZone(java.time.ZoneOffset.UTC))
        verify(usage).increment(eq("http.req.2xx"), eq(day), eq(1L))
        verify(usage).increment(eq("http.route.articles.id.2xx"), eq(day), eq(1L))
        verify(usage).increment(eq("http.latency.lt50"), eq(day), eq(1L))
    }

    @Test
    fun skipsHealthChecks() {
        whenever(usageProvider.ifAvailable).thenReturn(usage)
        val request: HttpServletRequest = mock()
        val response: HttpServletResponse = mock()
        val chain: FilterChain = mock()
        whenever(request.requestURI).thenReturn("/healthz")

        filter.doFilter(request, response, chain)

        verify(usage, never()).increment(any<String>(), any<LocalDate>(), any<Long>())
    }

    @Test
    fun latencyBucketsAndStatusClasses() {
        assertEquals("http.latency.lt50", httpLatencyFeature(49))
        assertEquals("http.latency.lt100", httpLatencyFeature(50))
        assertEquals("http.latency.lt100", httpLatencyFeature(99))
        assertEquals("http.latency.lt200", httpLatencyFeature(100))
        assertEquals("http.latency.lt500", httpLatencyFeature(200))
        assertEquals("http.latency.lt500", httpLatencyFeature(499))
        assertEquals("http.latency.ge500", httpLatencyFeature(500))
        assertEquals("1xx", statusClassOf(100))
        assertEquals("3xx", statusClassOf(301))
        assertEquals("4xx", statusClassOf(404))
        assertEquals("articlesany", sanitizeRouteTemplate("/articles*"))
        assertEquals("my_route", sanitizeRouteTemplate("/my-route/"))
        assertEquals(null, sanitizeRouteTemplate("///"))
    }

    @Test
    fun rejectionReasonsMapToFixedBuckets() {
        assertEquals("expired", rejectionReason(RuntimeException("token expired")))
        assertEquals("signature", rejectionReason(RuntimeException("signature validation failed")))
        assertEquals("other", rejectionReason(RuntimeException("boom")))
        assertEquals("other", rejectionReason(null))
        assertEquals("signature", rejectionReason(RuntimeException("signing key rejected")))
        assertEquals("malformed", rejectionReason(RuntimeException("malformed token")))
        assertEquals("malformed", rejectionReason(RuntimeException("could not parse header")))
        assertEquals("validation", rejectionReason(RuntimeException("audience mismatch")))
        assertEquals("validation", rejectionReason(RuntimeException("issuer unknown")))
        assertEquals("validation", rejectionReason(RuntimeException("validation failed")))
        assertEquals("expired", rejectionReason(RuntimeException("outer", RuntimeException("token expired"))))
    }
}
