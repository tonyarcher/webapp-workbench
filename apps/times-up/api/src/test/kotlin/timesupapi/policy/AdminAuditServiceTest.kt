package timesupapi.policy

import com.fasterxml.jackson.databind.ObjectMapper
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.extension.ExtendWith
import org.mockito.Mock
import org.mockito.junit.jupiter.MockitoExtension
import org.mockito.kotlin.any
import org.mockito.kotlin.eq
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import timesupapi.platform.ApiException
import timesupapi.usage.FeatureUsageEntity
import timesupapi.usage.FeatureUsageRepo
import java.time.Instant
import java.time.LocalDate
import java.util.UUID
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

@ExtendWith(MockitoExtension::class)
class AdminAuditServiceTest {
    @Mock lateinit var repo: ConnectorAuditRepo

    @Mock lateinit var audit: AuditService

    @Mock lateinit var usage: FeatureUsageRepo

    @Mock lateinit var pruner: AuditPruner

    private val service by lazy { AdminAuditService(repo, audit, usage, pruner, ObjectMapper()) }
    private val viewer = UUID.randomUUID()
    private val actor = UUID.randomUUID()

    private fun row(action: String) = ConnectorAuditEntity(
        id = UUID.randomUUID(),
        userId = actor,
        action = action,
        detail = "feed=x",
        createdAt = Instant.parse("2026-12-14T03:00:00Z"),
    )

    @Test
    fun timelineMapsRowsAndRecordsTheView() {
        whenever(pruner.retentionDays).thenReturn(180L)
        whenever(repo.findTimeline(eq(null), eq("admin."), eq(0), eq(5), eq(50)))
            .thenReturn(listOf(row("admin.feeds.pause")))

        val result = service.timeline(viewer, null, "admin.", null, "night")

        assertEquals(180L, result.retentionDays)
        assertEquals("admin.feeds.pause", result.rows.single().action)
        assertEquals(actor.toString(), result.rows.single().actor)
        verify(audit).record(eq(viewer), eq("admin.audit.view"), eq("rows=1"))
    }

    @Test
    fun exportTextBuildsLinesAndRejectsBadFormat() {
        whenever(repo.findTimeline(eq(actor.toString()), eq(null), eq(null), eq(null), eq(1_000)))
            .thenReturn(listOf(row("admin.push.testSend")))

        val text = service.export(viewer, "text", null, actor.toString(), null)

        assertEquals("text", text.format)
        assertEquals(true, text.content.contains("admin.push.testSend"))
        assertFailsWith<ApiException> { service.export(viewer, "yaml", null, null, null) }
    }

    @Test
    fun accessAggregatesAuthHttpAndAdminCounters() {
        whenever(pruner.retentionDays).thenReturn(180L)
        val day = LocalDate.of(2026, 12, 14)
        whenever(usage.findByDayBetweenOrderByDayAscFeatureAsc(any<LocalDate>(), any<LocalDate>())).thenReturn(
            listOf(
                FeatureUsageEntity(feature = "auth.reject.expired", day = day, count = 3),
                FeatureUsageEntity(feature = "http.req.2xx", day = day, count = 100),
                FeatureUsageEntity(feature = "http.route.admin.audit.timeline.2xx", day = day, count = 4),
                FeatureUsageEntity(feature = "http.route.admin.audit.timeline.4xx", day = day, count = 1),
                FeatureUsageEntity(feature = "http.latency.lt50", day = day, count = 80),
                FeatureUsageEntity(feature = "search.count", day = day, count = 9),
            ),
        )

        val access = service.access()

        assertEquals(3L, access.authRejections.single().count)
        assertEquals(100L, access.httpByStatusClass.single().count)
        assertEquals(5L, access.adminByStatusClass.sumOf { it.count })
        assertEquals(80L, access.httpLatencyBuckets.single().count)
    }

    @Test
    fun dayPartRangesAndValidation() {
        assertEquals(0 to 5, dayPartRange("night"))
        assertEquals(18 to 23, dayPartRange("EVENING"))
        assertEquals(null, dayPartRange(null))
        assertFailsWith<ApiException> { dayPartRange("dawn") }
    }
}
