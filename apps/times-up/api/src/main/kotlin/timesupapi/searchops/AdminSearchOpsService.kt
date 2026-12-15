package timesupapi.searchops

import org.springframework.stereotype.Service
import timesupapi.storage.StoragePressureService
import timesupapi.usage.FeatureUsageRepo
import java.time.Clock
import java.time.LocalDate
import java.time.ZoneOffset

private const val USAGE_WINDOW_DAYS = 29L
private const val STAGE2_ARTICLE_TRIGGER = 100_000_000L
private val UNDER_200MS = setOf("<50ms", "50-100ms", "100-200ms")

data class LatencyBucketJson(val label: String, val count: Long)

data class SearchUsageJson(
    val windowDays: Int,
    val searchCount: Long,
    val windowHits: Long,
    val plainCount: Long,
    val operatorCount: Long,
    val latencyBuckets: List<LatencyBucketJson>,
    val p95Bucket: String?,
)

data class TriggerReadingJson(val name: String, val reading: String, val threshold: String, val tripped: Boolean?)

data class AdminSearchOpsJson(
    val databaseBytes: Long,
    val dbTriggerBytes: Long,
    val articlesBytes: Long,
    val articleBodiesBytes: Long,
    val articleStateBytes: Long,
    val searchTrgmIndexBytes: Long,
    val articleCount: Long,
    val search: SearchUsageJson,
    val triggers: List<TriggerReadingJson>,
)

/** Ordered latency buckets; feature names match SearchMetricsRecorder. */
internal val LATENCY_BUCKETS: List<Pair<String, String>> = listOf(
    "search.latency.lt50" to "<50ms",
    "search.latency.lt100" to "50-100ms",
    "search.latency.lt200" to "100-200ms",
    "search.latency.lt500" to "200-500ms",
    "search.latency.ge500" to ">=500ms",
)

/**
 * Q8 search/index status: live relation sizes, aggregate search usage
 * (Q2 counters, no query text), and DB_SCALE_PLAN trigger readings.
 * Read-only: nothing here rebuilds, drops, or reindexes anything.
 */
@Service
class AdminSearchOpsService(
    private val articles: SearchIndexRepo,
    private val usage: FeatureUsageRepo,
    private val pressure: StoragePressureService,
) {
    internal var clock: Clock = Clock.systemUTC()

    fun ops(): AdminSearchOpsJson {
        val snapshot = pressure.snapshot()
        val articleCount = articles.count()
        val search = searchUsage()
        return AdminSearchOpsJson(
            databaseBytes = snapshot.databaseBytes,
            dbTriggerBytes = snapshot.dbTriggerBytes,
            articlesBytes = articles.articlesSizeBytes(),
            articleBodiesBytes = articles.articleBodiesSizeBytes(),
            articleStateBytes = articles.articleStateSizeBytes(),
            searchTrgmIndexBytes = articles.searchTrgmIndexBytes(),
            articleCount = articleCount,
            search = search,
            triggers = triggers(snapshot.databaseBytes, snapshot.dbTriggerBytes, articleCount, search),
        )
    }

    private fun searchUsage(): SearchUsageJson {
        val today = LocalDate.now(clock.withZone(ZoneOffset.UTC))
        val from = today.minusDays(USAGE_WINDOW_DAYS)
        val totals = usage.findByDayBetweenOrderByDayAscFeatureAsc(from, today)
            .filter { it.feature.startsWith("search.") }
            .groupingBy { it.feature }
            .fold(0L) { acc, row -> acc + row.count }
        val buckets = LATENCY_BUCKETS.map { (feature, label) ->
            LatencyBucketJson(label, totals[feature] ?: 0L)
        }
        val total = buckets.sumOf { it.count }
        return SearchUsageJson(
            windowDays = (USAGE_WINDOW_DAYS + 1).toInt(),
            searchCount = totals["search.count"] ?: 0L,
            windowHits = totals["search.window_hit"] ?: 0L,
            plainCount = totals["search.op.plain"] ?: 0L,
            operatorCount = totals["search.op.operator"] ?: 0L,
            latencyBuckets = buckets,
            p95Bucket = p95Bucket(buckets, total),
        )
    }

    private fun triggers(
        databaseBytes: Long,
        dbTriggerBytes: Long,
        articleCount: Long,
        search: SearchUsageJson,
    ): List<TriggerReadingJson> = stageOneTriggers(search) + listOf(
        TriggerReadingJson(
            "Stage 2 article volume",
            articleCount.toString(),
            STAGE2_ARTICLE_TRIGGER.toString(),
            articleCount >= STAGE2_ARTICLE_TRIGGER,
        ),
        TriggerReadingJson(
            "Storage pressure",
            databaseBytes.toString(),
            dbTriggerBytes.toString(),
            databaseBytes >= dbTriggerBytes,
        ),
    )

    private fun stageOneTriggers(search: SearchUsageJson): List<TriggerReadingJson> = listOf(
        TriggerReadingJson(
            "Stage 1 search latency",
            search.p95Bucket ?: "no searches recorded",
            "p95 under 200ms at 10m documents",
            search.p95Bucket?.let { it !in UNDER_200MS },
        ),
        TriggerReadingJson(
            "Stage 1 relevance",
            "not recorded",
            "FTS relevance misses prompt Meilisearch/Typesense",
            null,
        ),
    )
}

/** First bucket whose cumulative count reaches 95% of the recorded total. */
internal fun p95Bucket(buckets: List<LatencyBucketJson>, total: Long): String? {
    if (total <= 0L) return null
    val threshold = total * 95.0 / 100.0
    var cumulative = 0.0
    for (bucket in buckets) {
        cumulative += bucket.count
        if (cumulative >= threshold) return bucket.label
    }
    return buckets.lastOrNull()?.label
}
