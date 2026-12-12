package timesupapi.ingest

import timesupapi.articles.ArticleEntity
import timesupapi.articles.ArticleMaintenanceRepo
import timesupapi.articles.ArticleRepo
import timesupapi.articles.excerptOf
import timesupapi.articles.normalizeLink
import timesupapi.feeds.FeedEntity
import timesupapi.feeds.ParsedItem
import timesupapi.feeds.firstImageUrl
import timesupapi.platform.MAX_ARTICLES_PER_FEED
import timesupapi.storage.BodyStore

/**
 * Shared article save pipeline: RSS/Atom, JSON Feed, scraped pages, client
 * renders, and ActivityPub outboxes all land here. One path keeps dedupe
 * (feed plus guid), excerpt backfill, and popularity maintenance identical.
 */
internal fun saveFeedItems(
    feed: FeedEntity,
    items: List<ParsedItem>,
    articles: ArticleRepo,
    maintenance: ArticleMaintenanceRepo,
    pending: PendingApply,
    bodyStore: BodyStore,
    mirror: timesupapi.silo.SiloMirror,
): Int {
    val saved = items.mapNotNull { saveFeedItem(feed, it, articles, bodyStore) }
    val links = saved.mapNotNull { it.normLink }
    if (links.isNotEmpty()) maintenance.updatePopularity(feed.id!!, links.toTypedArray())
    maintenance.updateLonelyHot(feed.id!!)
    maintenance.pruneFeed(feed.id!!, MAX_ARTICLES_PER_FEED)
    pending.applyForFeed(feed.id!!)
    mirrorAfterCommit(mirror, feed, saved)
    return links.size
}

/**
 * Mirror after the surrounding transaction commits: the HTTP post must not
 * hold a DB connection open, nor publish rows a rollback would erase.
 * Outside a transaction (unit tests, direct calls) it runs inline.
 */
private fun mirrorAfterCommit(
    mirror: timesupapi.silo.SiloMirror,
    feed: FeedEntity,
    saved: List<timesupapi.articles.ArticleEntity>,
) {
    if (saved.isEmpty()) return
    if (!org.springframework.transaction.support.TransactionSynchronizationManager.isSynchronizationActive()) {
        timesupapi.silo.mirrorQuietly(mirror, feed, saved)
        return
    }
    org.springframework.transaction.support.TransactionSynchronizationManager.registerSynchronization(
        object : org.springframework.transaction.support.TransactionSynchronization {
            override fun afterCommit() {
                timesupapi.silo.mirrorQuietly(mirror, feed, saved)
            }
        },
    )
}

internal fun saveFeedItem(
    feed: FeedEntity,
    item: ParsedItem,
    articles: ArticleRepo,
    bodyStore: BodyStore,
): ArticleEntity? {
    val html = truncatedHtml(item)
    val link = item.link
    val norm = link?.let { normalizeLink(it) }
    val entity = toEntity(feed, item, html, link, norm)
    val existing = articles.findByFeedIdAndGuid(feed.id!!, item.guid)
    if (existing == null) return insertItem(entity, html, articles, bodyStore)
    return refreshItem(existing, entity, html, articles, bodyStore)
}

private fun insertItem(
    entity: ArticleEntity,
    html: String,
    articles: ArticleRepo,
    bodyStore: BodyStore,
): ArticleEntity {
    // Full-text extraction is on-demand. Poller ingest stores the feed
    // body only, so one feed cannot trigger hundreds of page fetches.
    entity.excerpt = excerptOf(html)
    entity.image = firstImageUrl(html, entity.link)
    articles.save(entity)
    bodyStore.put(entity.id, html)
    return entity
}

private fun refreshItem(
    existing: ArticleEntity,
    entity: ArticleEntity,
    html: String,
    articles: ArticleRepo,
    bodyStore: BodyStore,
): ArticleEntity? {
    // The stored body may be the one-time full-text extraction, which the
    // feed excerpt cannot reproduce. Keep it and refresh list-level fields.
    val stored = bodyStore.get(existing.id)?.takeIf { it.isNotBlank() }
    val body = stored ?: html
    entity.excerpt = excerptOf(body)
    entity.image = firstImageUrl(body, entity.link)
    // A poll that finds the same story with the same fields must not rewrite
    // the row: that churns writes and can reset extracted article metadata.
    if (existing.sameContent(entity)) return null
    articles.save(entity)
    bodyStore.put(entity.id, body)
    return entity
}
