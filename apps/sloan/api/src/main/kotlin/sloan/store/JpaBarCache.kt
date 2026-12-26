package sloan.store

import org.springframework.boot.autoconfigure.condition.ConditionalOnBean
import org.springframework.data.domain.PageRequest
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import sloan.domain.Bar
import sloan.persist.PriceCacheEntity
import sloan.persist.PriceCacheRepo
import javax.sql.DataSource

private const val DAY_MS = 24 * 60 * 60 * 1000L
private const val MAX_BARS = 5_000

@Service
@ConditionalOnBean(DataSource::class)
class JpaBarCache(private val cache: PriceCacheRepo) : BarCache {
    override fun getBars(symbol: String, interval: String, from: Long, to: Long): List<Bar> {
        val rows =
            cache.findBySymbolAndIntervalAndDateGreaterThanEqualAndDateLessThanEqualOrderByDateAsc(
                symbol,
                interval,
                from - DAY_MS,
                to + DAY_MS,
                PageRequest.of(0, MAX_BARS),
            )
        return rows.filter { it.date in from..to }.map { it.toBar() }
    }

    @Transactional
    override fun upsertBars(symbol: String, interval: String, bars: List<Bar>) {
        bars.forEach { bar ->
            cache.save(
                PriceCacheEntity(symbol, interval, bar.time, bar.open, bar.high, bar.low, bar.close, bar.volume),
            )
        }
    }
}
