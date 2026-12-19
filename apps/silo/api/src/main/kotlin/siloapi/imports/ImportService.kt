package siloapi.imports

import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import siloapi.articles.ArticleEntity
import siloapi.articles.ArticleRepo
import siloapi.feeds.FeedEntity
import siloapi.feeds.FeedRepo
import siloapi.feeds.canonicalFeedUrl
import java.time.Instant
import java.util.UUID

@Service
class ImportService(
    private val feeds: FeedRepo,
    private val articles: ArticleRepo,
    private val em: jakarta.persistence.EntityManager,
) {
    @Transactional
    fun apply(body: ImportBody): ImportResult {
        validate(body)
        val feedIdMap = mutableMapOf<UUID, UUID>()
        val feedEntities = body.feeds.map { incoming -> upsertFeed(incoming, feedIdMap) }
        feeds.flush()
        val articleEntities = body.articles.map { it.toEntity(feedIdMap) }
        articles.saveAll(articleEntities)
        return ImportResult(feeds = feedEntities.size, articles = articleEntities.size)
    }

    private fun upsertFeed(incoming: ImportFeed, feedIdMap: MutableMap<UUID, UUID>): FeedEntity {
        val requestedId = requireNotNull(incoming.id)
        val canonicalUrl = canonicalFeedUrl(incoming.xmlUrl)
        val byUrl = feeds.findByXmlUrl(canonicalUrl)
        val byId = feeds.findById(requestedId).orElse(null)
        mergeDuplicateRows(byUrl, byId)
        val target = byUrl ?: byId
        val entity = incoming.toEntity(requestedId = requestedId, canonicalUrl = canonicalUrl, existing = target)
        val saved = if (target == null) {
            em.persist(entity)
            entity
        } else {
            feeds.save(entity)
        }
        val actualId = requireNotNull(saved.id)
        feedIdMap[requestedId] = actualId
        return saved
    }

    private fun mergeDuplicateRows(byUrl: FeedEntity?, byId: FeedEntity?) {
        if (byUrl == null || byId == null) return
        val keepId = byUrl.id ?: return
        val dropId = byId.id ?: return
        if (keepId == dropId) return
        em.createQuery("update ArticleEntity a set a.feedId = :keep where a.feedId = :drop")
            .setParameter("keep", keepId)
            .setParameter("drop", dropId)
            .executeUpdate()
        feeds.delete(byId)
        feeds.flush()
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
    requireField(article.feedId != UUID(0, 0), "article feedId required")
}

private fun requireField(ok: Boolean, message: String) {
    if (!ok) throw siloapi.web.ApiException(org.springframework.http.HttpStatus.BAD_REQUEST, message)
}

private fun ImportFeed.toEntity(requestedId: UUID, canonicalUrl: String, existing: FeedEntity?): FeedEntity =
    FeedEntity(
        id = existing?.id ?: requestedId,
        xmlUrl = canonicalUrl,
        siteUrl = siteUrl,
        title = title,
        icon = icon,
        addedAt = existing?.addedAt ?: addedAt ?: Instant.now(),
        sourceKind = sourceKind,
        pageUrl = pageUrl,
    )

private fun ImportArticle.toEntity(feedIdMap: Map<UUID, UUID>): ArticleEntity {
    val now = Instant.now()
    return ArticleEntity(
        id = id,
        feedId = feedIdMap[feedId] ?: feedId,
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
}
