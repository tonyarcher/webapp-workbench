package timesupapi.facets
import java.time.Instant
import java.time.ZoneOffset
import java.util.UUID

private const val TOP_LIMIT = 15
private const val POPULAR_MIN = 4f
private const val LENGTH_MEDIUM_MIN = 1200
private const val LENGTH_LONG_MIN = 6000
private const val WEEK_DAYS_BACK = 6L
private const val MONTH_DAYS_BACK = 29L
private const val DAY_SECONDS = 86_400L
private const val TOPIC_LABEL_CAP = 60

/** One scanned row, already joined with the reader's state. */
data class FacetScanRow(
    val articleId: String,
    val feedId: UUID,
    val author: String?,
    val publishedAt: Instant,
    val hasImage: Boolean,
    val popularity: Float,
    val excerptLength: Int,
    val starred: Boolean,
    val read: Boolean,
)

/**
 * Facet counts over one scanned result set (base query with facet-dimension
 * operators stripped by the service). Counts describe the set the reader
 * can expand from; applying a value re-queries with that operator added.
 */
object FacetCompute {
    fun compute(
        rows: List<FacetScanRow>,
        topicCounts: Map<String, Long>,
        feedTitles: Map<UUID, String>,
        folderTitles: Map<UUID, String>,
        folderOfFeed: Map<UUID, List<UUID>>,
        now: Instant,
    ): List<FacetDimensionJson> = listOf(
        FacetDimensionJson("feed", "Feed", feedValues(rows, feedTitles)),
        FacetDimensionJson("folder", "Folder", folderValues(rows, folderOfFeed, folderTitles)),
        FacetDimensionJson("author", "Author", authorValues(rows)),
        FacetDimensionJson("topic", "Topic", topicValues(topicCounts)),
        FacetDimensionJson("date", "Date", dateValues(rows, now)),
    ) + fixedDimensions(rows)

    private fun fixedDimensions(rows: List<FacetScanRow>): List<FacetDimensionJson> =
        listOf(stateDimension(rows)) + taggedDimensions(rows)

    private fun stateDimension(rows: List<FacetScanRow>): FacetDimensionJson = FacetDimensionJson(
        "state",
        "State",
        listOf(
            FacetValueJson("starred", "Starred", rows.count { it.starred }),
            FacetValueJson("unread", "Unread", rows.count { !it.read }),
            FacetValueJson("read", "Read", rows.count { it.read }),
        ),
    )

    private fun taggedDimensions(rows: List<FacetScanRow>): List<FacetDimensionJson> {
        val images = rows.count { it.hasImage }
        val popular = rows.count { it.popularity >= POPULAR_MIN }
        val short = rows.count { it.excerptLength < LENGTH_MEDIUM_MIN }
        val medium = rows.count { it.excerptLength in LENGTH_MEDIUM_MIN until LENGTH_LONG_MIN }
        val long = rows.count { it.excerptLength >= LENGTH_LONG_MIN }
        return listOf(
            FacetDimensionJson("media", "Media", listOf(FacetValueJson("image", "With image", images))),
            FacetDimensionJson("signal", "Signal", listOf(FacetValueJson("popular", "Popular (4+)", popular))),
            FacetDimensionJson(
                "length",
                "Length",
                listOf(
                    FacetValueJson("short", "Short", short),
                    FacetValueJson("medium", "Medium", medium),
                    FacetValueJson("long", "Long", long),
                ),
            ),
        )
    }

    private fun topValues(counts: Map<String, Int>, limit: Int = TOP_LIMIT): List<FacetValueJson> =
        counts.entries.sortedWith(compareByDescending<Map.Entry<String, Int>> { it.value }.thenBy { it.key })
            .take(limit)
            .map { FacetValueJson(it.key, it.key, it.value) }

    private fun feedValues(rows: List<FacetScanRow>, titles: Map<UUID, String>): List<FacetValueJson> {
        val counts = rows.groupingBy { it.feedId }.eachCount()
        return counts.entries.sortedWith(
            compareByDescending<Map.Entry<UUID, Int>> { it.value }.thenBy {
                titles[it.key]
                    ?: ""
            },
        )
            .take(TOP_LIMIT)
            .map { FacetValueJson(it.key.toString(), titles[it.key] ?: it.key.toString(), it.value) }
    }

    private fun folderValues(
        rows: List<FacetScanRow>,
        folderOfFeed: Map<UUID, List<UUID>>,
        titles: Map<UUID, String>,
    ): List<FacetValueJson> {
        val counts = mutableMapOf<UUID, Int>()
        for (row in rows) {
            for (folderId in folderOfFeed[row.feedId].orEmpty()) counts.merge(folderId, 1, Int::plus)
        }
        return counts.entries.sortedWith(
            compareByDescending<Map.Entry<UUID, Int>> { it.value }.thenBy {
                titles[it.key]
                    ?: ""
            },
        )
            .take(TOP_LIMIT)
            .map { FacetValueJson(it.key.toString(), titles[it.key] ?: it.key.toString(), it.value) }
    }

    private fun authorValues(rows: List<FacetScanRow>): List<FacetValueJson> {
        val counts = rows.mapNotNull { it.author?.trim()?.takeIf { name -> name.isNotEmpty() } }
            .groupingBy { it }.eachCount()
        return topValues(counts)
    }

    private fun topicValues(topicCounts: Map<String, Long>): List<FacetValueJson> =
        topicCounts.entries.sortedByDescending { it.value }.take(TOP_LIMIT)
            .map { entry ->
                val label = entry.key.removePrefix("phrase:").removePrefix("link:").take(TOPIC_LABEL_CAP)
                FacetValueJson(entry.key, label, entry.value.toInt())
            }

    private fun dateValues(rows: List<FacetScanRow>, now: Instant): List<FacetValueJson> {
        val todayStart = now.atZone(ZoneOffset.UTC).toLocalDate().atStartOfDay(ZoneOffset.UTC).toInstant()
        val weekStart = todayStart.minusSeconds(WEEK_DAYS_BACK * DAY_SECONDS)
        val monthStart = todayStart.minusSeconds(MONTH_DAYS_BACK * DAY_SECONDS)
        fun bucket(at: Instant): String = when {
            !at.isBefore(todayStart) -> "today"
            !at.isBefore(weekStart) -> "week"
            !at.isBefore(monthStart) -> "month"
            else -> "older"
        }
        val counts = rows.groupingBy { bucket(it.publishedAt) }.eachCount()
        return listOf(
            FacetValueJson("today", "Today", counts["today"] ?: 0),
            FacetValueJson("week", "Last 7 days", counts["week"] ?: 0),
            FacetValueJson("month", "Last 30 days", counts["month"] ?: 0),
            FacetValueJson("older", "Older", counts["older"] ?: 0),
        )
    }
}
