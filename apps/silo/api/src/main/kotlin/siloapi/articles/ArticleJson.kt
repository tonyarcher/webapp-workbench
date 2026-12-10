package siloapi.articles

import java.time.Instant
import java.util.UUID

data class ArticleJson(
    val id: String,
    val feedId: UUID,
    val guid: String,
    val title: String,
    val link: String?,
    val domain: String?,
    val author: String?,
    val summary: String?,
    val excerpt: String?,
    val image: String?,
    val sourceKind: String?,
    val canonicalUrl: String?,
    val sourceUrl: String?,
    val comments: Int?,
    val publishedAt: Instant,
    val fetchedAt: Instant,
)

fun ArticleEntity.toJson(): ArticleJson {
    val result = ArticleJson(
        id = id,
        feedId = feedId,
        guid = guid,
        title = title,
        link = link,
        domain = domain,
        author = author,
        summary = summary,
        excerpt = excerpt,
        image = image,
        sourceKind = sourceKind,
        canonicalUrl = canonicalUrl,
        sourceUrl = sourceUrl,
        comments = comments,
        publishedAt = publishedAt,
        fetchedAt = fetchedAt,
    )
    return result
}
