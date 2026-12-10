package siloapi.imports

import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import siloapi.articles.ArticleEntity
import siloapi.articles.ArticleRepo
import siloapi.feeds.FeedEntity
import siloapi.feeds.FeedRepo
import java.time.Instant

@Service
class ImportService(private val feeds: FeedRepo, private val articles: ArticleRepo) {
    @Transactional
    fun apply(body: ImportBody): ImportResult {
        validate(body)
        val feedEntities = body.feeds.map { it.toEntity() }
        feeds.saveAll(feedEntities)
        val articleEntities = body.articles.map { it.toEntity() }
        articles.saveAll(articleEntities)
        return ImportResult(feeds = feedEntities.size, articles = articleEntities.size)
    }
}

private fun validate(body: ImportBody) {
    body.feeds.forEach { feed -> validateFeed(feed) }
    body.articles.forEach { article -> validateArticle(article) }
}

private fun validateFeed(feed: ImportFeed) {
    requireField(feed.id != null, "feed id required")
    requireField(feed.xmlUrl.isNotBlank(), "feed xmlUrl required")
}

private fun validateArticle(article: ImportArticle) {
    requireField(article.id.isNotBlank(), "article id required")
    requireField(article.feedId != java.util.UUID(0, 0), "article feedId required")
}

private fun requireField(ok: Boolean, message: String) {
    if (!ok) throw siloapi.web.ApiException(org.springframework.http.HttpStatus.BAD_REQUEST, message)
}

private fun ImportFeed.toEntity(): FeedEntity {
    val entity = FeedEntity(
        id = id,
        xmlUrl = xmlUrl,
        siteUrl = siteUrl,
        title = title,
        icon = icon,
        addedAt = addedAt ?: Instant.now(),
        sourceKind = sourceKind,
        pageUrl = pageUrl,
    )
    return entity
}

private fun ImportArticle.toEntity(): ArticleEntity {
    val now = Instant.now()
    val entity = ArticleEntity(
        id = id,
        feedId = feedId,
        guid = guid,
        title = title,
        link = link,
        normLink = normLink,
        domain = domain,
        author = author,
        summary = summary,
        excerpt = excerpt,
        image = image,
        sourceKind = sourceKind,
        canonicalUrl = canonicalUrl,
        sourceUrl = sourceUrl,
        comments = comments,
        publishedAt = publishedAt ?: now,
        fetchedAt = fetchedAt ?: now,
    )
    return entity
}
