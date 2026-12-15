package timesupapi.articles

import org.junit.jupiter.api.Test
import org.junit.jupiter.api.extension.ExtendWith
import org.mockito.Mock
import org.mockito.junit.jupiter.MockitoExtension
import org.mockito.kotlin.any
import org.mockito.kotlin.eq
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import timesupapi.usage.FeatureUsageRepo
import java.time.LocalDate
import kotlin.test.assertEquals

@ExtendWith(MockitoExtension::class)
class SearchMetricsRecorderTest {
    @Mock lateinit var usage: FeatureUsageRepo

    private val recorder by lazy { SearchMetricsRecorder(usage) }

    @Test
    fun latencyBucketsBoundaries() {
        assertEquals("search.latency.lt50", latencyBucketFeature(0))
        assertEquals("search.latency.lt50", latencyBucketFeature(49))
        assertEquals("search.latency.lt100", latencyBucketFeature(50))
        assertEquals("search.latency.lt200", latencyBucketFeature(100))
        assertEquals("search.latency.lt500", latencyBucketFeature(200))
        assertEquals("search.latency.ge500", latencyBucketFeature(500))
    }

    @Test
    fun recordCountsPlainSearchWithoutWindowHit() {
        val search = ParsedSearchQuery(text = "cats", tokens = listOf("cats"), operators = SearchOperators())

        recorder.record(search, windowHit = false, elapsedMs = 42)

        val day = LocalDate.now(recorder.clock.withZone(java.time.ZoneOffset.UTC))
        verify(usage).increment(eq("search.count"), eq(day), eq(1L))
        verify(usage).increment(eq("search.latency.lt50"), eq(day), eq(1L))
        verify(usage).increment(eq("search.op.plain"), eq(day), eq(1L))
    }

    @Test
    fun recordCountsOperatorSearchWithWindowHit() {
        val search = ParsedSearchQuery(
            text = "",
            tokens = emptyList(),
            operators = SearchOperators(authors = listOf("reuters")),
        )

        recorder.record(search, windowHit = true, elapsedMs = 750)

        val day = LocalDate.now(recorder.clock.withZone(java.time.ZoneOffset.UTC))
        verify(usage).increment(eq("search.op.operator"), eq(day), eq(1L))
        verify(usage).increment(eq("search.latency.ge500"), eq(day), eq(1L))
        verify(usage).increment(eq("search.window_hit"), eq(day), eq(1L))
    }

    @Test
    fun recordSwallowsCounterFailures() {
        whenever(usage.increment(any<String>(), any<LocalDate>(), any<Long>()))
            .thenThrow(IllegalStateException("db down"))
        val search = ParsedSearchQuery(text = "cats", tokens = listOf("cats"), operators = SearchOperators())

        recorder.record(search, windowHit = false, elapsedMs = 1)
    }
}
