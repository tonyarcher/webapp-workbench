package timesupapi.usage

import org.springframework.stereotype.Service
import java.time.LocalDate

private const val TRENDS_WINDOW_DAYS: Long = 6
private const val MIN_TREND_COUNT: Long = 10

data class TrendRowJson(val feature: String, val count: Long)

data class TrendsJson(val from: LocalDate, val to: LocalDate, val rows: List<TrendRowJson>)

/**
 * E3 anonymous trend signals: 7-day sums over the opt-in daily feature
 * aggregates. Rows under the minimum count are dropped so a handful of
 * readers can never be singled out; results never resolve to a person.
 */
@Service
class TrendsService(private val repo: FeatureUsageRepo) {
    fun trends(today: LocalDate): TrendsJson {
        val from = today.minusDays(TRENDS_WINDOW_DAYS)
        val rows = repo.findByDayBetweenOrderByDayAscFeatureAsc(from, today)
            .filter { it.day >= from }
            .groupBy { it.feature }
            .mapValues { (_, dayRows) -> dayRows.sumOf { it.count } }
            .filterValues { it >= MIN_TREND_COUNT }
            .entries
            .sortedByDescending { it.value }
            .map { TrendRowJson(feature = it.key, count = it.value) }
        return TrendsJson(from = from, to = today, rows = rows)
    }
}
