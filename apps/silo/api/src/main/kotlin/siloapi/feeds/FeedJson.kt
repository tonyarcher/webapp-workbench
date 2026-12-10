package siloapi.feeds

import java.time.Instant
import java.util.UUID

data class FeedJson(
    val id: UUID,
    val xmlUrl: String,
    val siteUrl: String?,
    val title: String,
    val icon: String?,
    val sourceKind: String,
    val pageUrl: String?,
    val addedAt: Instant,
)

fun FeedEntity.toJson(): FeedJson {
    val result = FeedJson(
        id = id ?: UUID(0, 0),
        xmlUrl = xmlUrl,
        siteUrl = siteUrl,
        title = title,
        icon = icon,
        sourceKind = sourceKind,
        pageUrl = pageUrl,
        addedAt = addedAt,
    )
    return result
}
