package timesupapi.articles

import org.jsoup.Jsoup
import org.springframework.http.HttpStatus
import org.springframework.stereotype.Service
import timesupapi.feeds.SubscriptionRepo
import timesupapi.fetch.PageFetcher
import timesupapi.interests.SourceRepo
import timesupapi.platform.ApiException
import timesupapi.platform.safeHttpUrl
import java.util.UUID

private val META_SELECTORS = listOf(
    "meta[property=og:image][content]",
    "meta[name=twitter:image][content]",
    "link[rel=image_src][href]",
    "meta[itemprop=image][content]",
    "meta[name=image][content]",
)

/** Read the image a publisher advertises for an article, independent of its feed. */
internal fun metaImage(html: String, pageUrl: String): String? {
    val doc = Jsoup.parse(html, pageUrl)
    return META_SELECTORS.firstNotNullOfOrNull { selector ->
        val node = doc.selectFirst(selector)
        // absUrl resolves relative values against the article page's base URI.
        val raw = node?.absUrl("content")?.ifBlank { node.absUrl("href") }
        val safe = raw?.let { safeHttpUrl(it) }
        safe?.takeIf { it.startsWith("https://") }
    }
}

data class ArticleImageResult(val image: String?, val fetched: Boolean)

@Service
class ArticleImageService(
    private val articles: ArticleRepo,
    private val subs: SubscriptionRepo,
    private val sources: SourceRepo,
    private val pages: PageFetcher,
) {
    fun findForUser(userId: UUID, articleId: String): ArticleImageResult {
        val article = articles.findById(articleId).orElseThrow {
            ApiException(HttpStatus.NOT_FOUND, "Article not found")
        }
        if (article.feedId !in subs.findFeedIdsByUserId(userId).toSet() &&
            !sources.existsByUserIdAndFeedId(userId, article.feedId)
        ) {
            throw ApiException(HttpStatus.NOT_FOUND, "Article not found")
        }
        val link = safeHttpUrl(article.link) ?: return ArticleImageResult(null, false)
        val html = runCatching { pages.fetchHtml(link) }.getOrNull() ?: return ArticleImageResult(null, false)
        val image = metaImage(html, link) ?: return ArticleImageResult(null, true)
        if (article.image != image) {
            article.image = image
            articles.save(article)
        }
        return ArticleImageResult(image, true)
    }
}
