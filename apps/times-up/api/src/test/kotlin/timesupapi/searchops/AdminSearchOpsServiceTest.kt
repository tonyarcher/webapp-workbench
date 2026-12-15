package timesupapi.searchops

import org.junit.jupiter.api.Test
import org.junit.jupiter.api.extension.ExtendWith
import org.mockito.Mock
import org.mockito.junit.jupiter.MockitoExtension
import org.mockito.kotlin.any
import org.mockito.kotlin.whenever
import timesupapi.storage.StoragePressure
import timesupapi.storage.StoragePressureService
import timesupapi.usage.FeatureUsageEntity
import timesupapi.usage.FeatureUsageRepo
import java.time.LocalDate
import kotlin.test.assertEquals
import kotlin.test.assertNull

@ExtendWith(MockitoExtension::class)
class AdminSearchOpsServiceTest {
    @Mock lateinit var articles: SearchIndexRepo

    @Mock lateinit var usage: FeatureUsageRepo

    @Mock lateinit var pressure: StoragePressureService

    private val service by lazy { AdminSearchOpsService(articles, usage, pressure) }
    private val day: LocalDate = LocalDate.of(2026, 12, 14)

    private fun row(feature: String, count: Long, on: LocalDate = day) =
        FeatureUsageEntity(feature = feature, day = on, count = count)

    private fun stubSizes() {
        whenever(articles.count()).thenReturn(1_234L)
        whenever(articles.articlesSizeBytes()).thenReturn(100L)
        whenever(articles.articleBodiesSizeBytes()).thenReturn(200L)
        whenever(articles.articleStateSizeBytes()).thenReturn(300L)
        whenever(articles.searchTrgmIndexBytes()).thenReturn(400L)
        whenever(pressure.snapshot()).thenReturn(
            StoragePressure(
                databaseBytes = 500L,
                backupMinutes = 1L,
                dbTriggerBytes = 600L,
                backupTriggerMinutes = 15L,
            ),
        )
    }

    private fun stubUsageRows() {
        whenever(usage.findByDayBetweenOrderByDayAscFeatureAsc(any<LocalDate>(), any<LocalDate>())).thenReturn(
            listOf(
                row("search.count", 60),
                row("search.count", 40, day.minusDays(1)),
                row("search.latency.lt50", 90),
                row("search.latency.lt100", 5),
                row("search.latency.lt200", 3),
                row("search.latency.lt500", 2),
                row("search.window_hit", 7),
                row("search.op.plain", 80),
                row("search.op.operator", 20),
                row("tab_opened", 999),
            ),
        )
    }

    @Test
    fun opsProjectsSizesUsageBucketsAndTriggers() {
        stubSizes()
        stubUsageRows()

        val ops = service.ops()

        assertEquals(400L, ops.searchTrgmIndexBytes)
        assertEquals(100L, ops.search.searchCount)
        assertEquals(7L, ops.search.windowHits)
        assertEquals(80L, ops.search.plainCount)
        assertEquals(20L, ops.search.operatorCount)
        assertEquals("50-100ms", ops.search.p95Bucket)
        assertEquals(false, ops.triggers[0].tripped)
        assertNull(ops.triggers[1].tripped)
        assertEquals(false, ops.triggers[2].tripped)
        assertEquals(false, ops.triggers[3].tripped)
    }

    @Test
    fun opsWithNoSearchesReportsNullP95AndUntrippedTriggers() {
        stubSizes()
        whenever(usage.findByDayBetweenOrderByDayAscFeatureAsc(any<LocalDate>(), any<LocalDate>()))
            .thenReturn(emptyList())

        val ops = service.ops()

        assertEquals(0L, ops.search.searchCount)
        assertEquals(null, ops.search.p95Bucket)
        assertEquals(null, ops.triggers[0].tripped)
    }

    @Test
    fun p95BucketEdges() {
        assertEquals(null, p95Bucket(emptyList(), 0))
        val buckets = listOf(LatencyBucketJson("<50ms", 10))
        assertEquals("<50ms", p95Bucket(buckets, 10))
    }
}
