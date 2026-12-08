package timesupapi.usage

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import org.mockito.kotlin.any
import org.mockito.kotlin.mock
import org.mockito.kotlin.whenever
import java.time.LocalDate

class TrendsServiceTest {
    private val repo: FeatureUsageRepo = mock()
    private val service = TrendsService(repo)

    private fun row(feature: String, day: LocalDate, count: Long): FeatureUsageEntity =
        FeatureUsageEntity(feature = feature, day = day, count = count)

    @Test
    fun sumsLastSevenDaysAndDropsSmallCounts() {
        val today = LocalDate.parse("2026-12-08")
        whenever(repo.findByDayBetweenOrderByDayAscFeatureAsc(any(), any())).thenAnswer { invocation ->
            val from = invocation.getArgument<LocalDate>(0)
            val to = invocation.getArgument<LocalDate>(1)
            listOf(
                row("tab_opened", from, 40),
                row("tab_opened", to, 60),
                row("body_loaded", to, 3),
                row("board_opened", to, 25),
                row("digest_read", from.minusDays(2), 500),
            )
        }

        val trends = service.trends(today)

        assertEquals(today.minusDays(6), trends.from)
        assertEquals(today, trends.to)
        assertEquals(2, trends.rows.size)
        assertEquals("tab_opened", trends.rows[0].feature)
        assertEquals(100L, trends.rows[0].count)
        assertEquals("board_opened", trends.rows[1].feature)
        assertEquals(25L, trends.rows[1].count)
    }

    @Test
    fun emptyWindowReturnsNoRows() {
        whenever(repo.findByDayBetweenOrderByDayAscFeatureAsc(any(), any())).thenReturn(emptyList())

        val trends = service.trends(LocalDate.parse("2026-12-08"))

        assertEquals(0, trends.rows.size)
    }
}
