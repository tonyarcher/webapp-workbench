package siloapi.imports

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

data class ImportArticle(
    val id: String = "",
    val feedId: UUID = UUID(0, 0),
    val guid: String = "",
    val title: String = "",
    val link: String? = null,
    val normLink: String? = null,
    val domain: String? = null,
    val author: String? = null,
    val summary: String? = null,
    val excerpt: String? = null,
    val image: String? = null,
    val sourceKind: String? = null,
    val canonicalUrl: String? = null,
    val sourceUrl: String? = null,
    val comments: Int? = null,
    val publishedAt: Instant? = null,
    val fetchedAt: Instant? = null,
)

data class ImportBody(val feeds: List<ImportFeed> = emptyList(), val articles: List<ImportArticle> = emptyList())

data class ImportResult(val feeds: Int, val articles: Int)
