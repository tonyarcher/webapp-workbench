package siloapi.imports

import com.fasterxml.jackson.annotation.JsonIgnoreProperties
import java.time.Instant
import java.util.UUID

data class ImportFeed(
    val id: UUID? = null,
    val xmlUrl: String = "",
    val siteUrl: String? = null,
    val title: String = "",
    val icon: String? = null,
    val sourceKind: String = "rss",
    val pageUrl: String? = null,
    val addedAt: Instant? = null,
)

/**
 * Slim article write shape: metadata only, never body text or images.
 * Legacy clients may still send summary/excerpt/image/author fields during
 * rollout; unknown properties are ignored and never stored.
 */
@JsonIgnoreProperties(ignoreUnknown = true)
data class ImportArticle(
    val id: String = "",
    val feedId: UUID = UUID(0, 0),
    val title: String = "",
    val link: String? = null,
    val domain: String? = null,
    val publishedAt: Instant? = null,
)

data class ImportBody(val feeds: List<ImportFeed> = emptyList(), val articles: List<ImportArticle> = emptyList())

data class ImportResult(val feeds: Int, val articles: Int)
