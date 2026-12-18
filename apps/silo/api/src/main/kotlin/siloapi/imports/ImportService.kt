package siloapi.imports

import org.springframework.http.HttpStatus
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import siloapi.articles.ArticleEntity
import siloapi.articles.ArticleRepo
import siloapi.feeds.FeedEntity
import siloapi.feeds.FeedRepo
import siloapi.library.LibraryPolicy
import siloapi.web.ApiException
import java.time.Instant

@Service
class ImportService(
    private val feeds: FeedRepo,
    private val articles: ArticleRepo,
    private val em: jakarta.persistence.EntityManager,
) {
    @Transactional
    fun apply(body: ImportBody): ImportResult {
        validate(body)
        enforceCaps(body)
        val feedEntities = body.feeds.map { it.toEntity() }
        feedEntities.forEach { upsertFeed(it) }
        feeds.flush()
        val articleEntities = body.articles.map { it.toEntity() }
        articles.saveAll(articleEntities)
        return ImportResult(feeds = feedEntities.size, articles = articleEntities.size)
    }

    /**
     * Merge cannot insert a new feed with a caller-assigned UUID
     * (GenerationType.UUID + pre-set id throws optimistic-lock failures in
     * Hibernate): persist new rows, merge existing ones.
     */
    private fun upsertFeed(entity: FeedEntity) {
        val id = entity.id
        if (id != null && feeds.existsById(id)) feeds.save(entity) else em.persist(entity)
    }

    private fun enforceCaps(body: ImportBody) {
        val feedIds = body.feeds.mapNotNull { it.id }.distinct()
        val existingFeeds = feeds.findAllById(feedIds).map { it.id }.toSet()
        val newFeeds = feedIds.size - existingFeeds.size
        if (newFeeds > 0 && feeds.count() + newFeeds > LibraryPolicy.MAX_FEEDS) {
            throw ApiException(HttpStatus.CONTENT_TOO_LARGE, "feed row cap exceeded")
        }
        val articleIds = body.articles.map { it.id }.distinct()
        val existingArticles = articles.findAllById(articleIds).map { it.id }.toSet()
        val newArticles = articleIds.size - existingArticles.size
        if (newArticles > 0 && articles.count() + newArticles > LibraryPolicy.MAX_ARTICLES) {
            throw ApiException(HttpStatus.CONTENT_TOO_LARGE, "article row cap exceeded")
        }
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
