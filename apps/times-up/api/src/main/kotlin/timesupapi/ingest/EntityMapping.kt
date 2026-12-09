package timesupapi.ingest

import timesupapi.articles.ArticleEntity
import timesupapi.articles.EngagementInput
import timesupapi.articles.contentEngagement
import timesupapi.articles.excerptOf
import timesupapi.articles.makeArticleId
import timesupapi.feeds.FeedEntity
import timesupapi.feeds.ParsedItem
import timesupapi.feeds.firstImageUrl
import timesupapi.platform.MAX_CONTENT_BYTES
import timesupapi.platform.domainOf
import timesupapi.platform.sanitizeHtml
import java.time.Instant

/** ParsedItem + feed -> stored article row. One mapping for every ingest path. */
internal fun toEntity(feed: FeedEntity, item: ParsedItem, html: String, link: String?, norm: String?): ArticleEntity {
    val engagement = contentEngagement(
        EngagementInput(item.title, html, item.summary, item.author, item.media),
    )
    return ArticleEntity(
        id = makeArticleId(feed.id!!.toString(), item.guid),
        feedId = feed.id!!,
        guid = item.guid,
        title = item.title.ifEmpty { "(untitled)" },
        link = link,
        normLink = norm,
        domain = link?.let { domainOf(it) }?.ifEmpty { null },
        author = item.author,
        summary = item.summary,
        excerpt = excerptOf(html),
        image = firstImageUrl(html, link),
        comments = item.comments,
        publishedAt = Instant.ofEpochMilli(item.published),
        fetchedAt = Instant.now(),
        engagement = engagement.toFloat(),
    ).also { applyProvenance(it, feed, norm, link) }
}

internal fun truncatedHtml(item: ParsedItem): String {
    val raw = item.content ?: item.summary.orEmpty()
    var html = sanitizeHtml(raw)
    if (html.length > MAX_CONTENT_BYTES) html = html.take(MAX_CONTENT_BYTES)
    if (item.media != null && firstImageUrl(html, item.link) != item.media) {
        html = sanitizeHtml("""<img src="${item.media}" alt="">""") + html
    }
    return html
}

private fun applyProvenance(entity: ArticleEntity, feed: FeedEntity, norm: String?, link: String?) {
    val scrape = isScrapeFeed(feed.sourceKind)
    entity.sourceKind = when (feed.sourceKind) {
        "activitypub" -> "activitypub"
        "atprotocol" -> "atprotocol"
        "reddit" -> "reddit"
        "youtube" -> "youtube"
        else -> if (scrape) "scrape" else "rss"
    }
    entity.connectorId = feed.connectorId ?: feed.sourceKind
    entity.connectorVersion = feed.connectorVersion ?: "1"
    entity.canonicalUrl = norm
    entity.sourceUrl = link
    entity.fetchMode = if (scrape) "scrape" else "poll"
}
