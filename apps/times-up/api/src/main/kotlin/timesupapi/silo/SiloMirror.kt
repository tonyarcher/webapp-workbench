package timesupapi.silo

import com.fasterxml.jackson.databind.ObjectMapper
import timesupapi.articles.ArticleEntity
import timesupapi.feeds.FeedEntity
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.time.Duration

private const val MIRROR_TIMEOUT_MS = 10_000L
private const val SERVICE_NAME = "times-up-api"

/** Best-effort dual-write of ingested feed/article metadata into Silo.
 *  Full bodies stay in the object store; only bounded summary/excerpt fields
 *  cross for display. Failures are logged by the caller and never fail ingest. */
interface SiloMirror {
    fun mirror(feed: FeedEntity, articles: List<ArticleEntity>)
}

/** No-op mirror used when SILO_BASE_URL is unset (local dev without Silo). */
object NoopSiloMirror : SiloMirror {
    override fun mirror(feed: FeedEntity, articles: List<ArticleEntity>) = Unit
}

/** HTTP mirror client: one batched POST /internal/import per ingest batch. */
class HttpSiloMirror(
    private val baseUrl: String?,
    private val token: String?,
    private val client: HttpClient = HttpClient.newBuilder()
        .connectTimeout(Duration.ofMillis(MIRROR_TIMEOUT_MS))
        .build(),
    private val mapper: ObjectMapper = ObjectMapper(),
) : SiloMirror {
    override fun mirror(feed: FeedEntity, articles: List<ArticleEntity>) {
        val base = baseUrl?.trim()?.trimEnd('/')?.takeIf { it.isNotEmpty() } ?: return
        if (feed.id == null || articles.isEmpty()) return
        val payload = mapper.writeValueAsString(mirrorPayload(feed, articles))
        val builder = HttpRequest.newBuilder(URI.create("$base/internal/import"))
            .timeout(Duration.ofMillis(MIRROR_TIMEOUT_MS))
            .header("Content-Type", "application/json")
            .POST(HttpRequest.BodyPublishers.ofString(payload))
        if (!token.isNullOrBlank()) builder.header("X-Silo-Token", token)
        val response = client.send(builder.build(), HttpResponse.BodyHandlers.discarding())
        if (response.statusCode() !in 200..299) {
            throw IllegalStateException("silo mirror HTTP " + response.statusCode())
        }
    }
}

/** Import payload matching Silo's /internal/import DTOs (feeds saved first).
 *  No full body crosses to Silo; bounded summary/excerpt are included for display. */
internal fun mirrorPayload(feed: FeedEntity, articles: List<ArticleEntity>): Map<String, Any?> {
    val feedJson = linkedMapOf<String, Any?>(
        "id" to feed.id?.toString(),
        "xmlUrl" to feed.xmlUrl,
        "siteUrl" to feed.siteUrl,
        "title" to feed.title,
        "icon" to feed.icon,
        "sourceKind" to feed.sourceKind,
        "pageUrl" to feed.pageUrl,
        "addedAt" to feed.addedAt.toString(),
    )
    val articleJson = articles.map { articleJsonOf(it) }
    val payload = linkedMapOf<String, Any?>("feeds" to listOf(feedJson), "articles" to articleJson)
    return payload
}

private fun articleJsonOf(article: ArticleEntity): Map<String, Any?> = linkedMapOf(
    "id" to article.id,
    "feedId" to article.feedId.toString(),
    "guid" to article.guid,
    "title" to article.title,
    "link" to article.link,
    "normLink" to article.normLink,
    "domain" to article.domain,
    "author" to article.author,
    "image" to article.image,
    "summary" to article.summary,
    "excerpt" to article.excerpt,
    "sourceKind" to article.sourceKind,
    "canonicalUrl" to article.canonicalUrl,
    "sourceUrl" to article.sourceUrl,
    "comments" to article.comments,
    "publishedAt" to article.publishedAt.toString(),
    "fetchedAt" to article.fetchedAt.toString(),
)

/** Log-and-swallow wrapper for ingest sites: mirroring never fails a save. */
internal fun mirrorQuietly(mirror: SiloMirror, feed: FeedEntity, articles: List<ArticleEntity>) {
    if (articles.isEmpty()) return
    try {
        mirror.mirror(feed, articles)
    } catch (@Suppress("TooGenericExceptionCaught") err: Exception) {
        timesupapi.platform.log.log(
            SERVICE_NAME,
            "warn",
            "silo mirror failed",
            mapOf("feed_id" to feed.id?.toString(), "err" to (err.message ?: "error")),
        )
    }
}
