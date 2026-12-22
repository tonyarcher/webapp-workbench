package timesupapi.mcp
import org.springframework.data.domain.PageRequest
import org.springframework.data.domain.Sort
import org.springframework.http.HttpStatus
import org.springframework.stereotype.Component
import timesupapi.ai.AiHighlightService
import timesupapi.articles.ArticleEntity
import timesupapi.articles.ArticleListQuery
import timesupapi.articles.ArticleListRow
import timesupapi.articles.ArticleRepo
import timesupapi.articles.ArticleScope
import timesupapi.articles.ArticleSort
import timesupapi.articles.DefaultArticleFilter
import timesupapi.articles.parseSearchQueryText
import timesupapi.feeds.SubscriptionRepo
import timesupapi.frontpage.wordCountOf
import timesupapi.platform.ApiException
import timesupapi.storage.BodyStore
import java.util.UUID

private const val SEARCH_LIMIT = 10
private const val MAX_SEARCH_LIMIT = 50
private const val MAX_SEARCH_OFFSET = 500

/** Resolved paging window for a search call. */
internal data class SearchWindow(val start: Int, val size: Int)

/** Clamp a client window: a huge offset must not scan the whole article table. */
internal fun searchWindow(limit: Int?, offset: Int?): SearchWindow {
    val size = (limit ?: SEARCH_LIMIT).coerceIn(1, MAX_SEARCH_LIMIT)
    val start = (offset ?: 0).coerceIn(0, MAX_SEARCH_OFFSET)
    return SearchWindow(start, size)
}

@Component
class McpArticleTools(
    private val listQuery: ArticleListQuery,
    private val articles: ArticleRepo,
    private val subs: SubscriptionRepo,
    private val bodies: BodyStore,
    private val highlights: AiHighlightService,
) {
    fun search(userId: UUID, q: String, limit: Int? = null, offset: Int? = null): Any {
        val window = searchWindow(limit, offset)
        val spec = DefaultArticleFilter.spec(
            userId,
            ArticleScope.All,
            false,
            ArticleSort.NEWEST,
            null,
            null,
            parseSearchQueryText(q),
        )
        val sort = Sort.by("publishedAt").descending().and(Sort.by("id").descending())
        val rows = listQuery.findAll(spec, PageRequest.of(0, window.start + window.size, sort)).drop(window.start)
        return mapOf(
            "limit" to window.size,
            "offset" to window.start,
            "articles" to rows.map(::articleRow),
        )
    }

    private fun articleRow(row: ArticleListRow): Map<String, Any?> = mapOf(
        "id" to row.id,
        "title" to row.title,
        "summary" to row.summary,
        "excerpt" to row.excerpt,
        "published" to row.publishedAt.toEpochMilli(),
    )

    fun summary(userId: UUID, articleId: String): Any {
        val article = owned(userId, articleId)
        return mapOf(
            "id" to article.id,
            "title" to article.title,
            "summary" to article.summary,
            "excerpt" to article.excerpt,
            "link" to article.link,
        )
    }

    fun body(userId: UUID, articleId: String): Any {
        val article = owned(userId, articleId)
        return mapOf("id" to article.id, "content" to bodies.get(article.id))
    }

    fun quote(userId: UUID, articleId: String): Any {
        val article = owned(userId, articleId)
        val body = bodies.get(article.id)
        val minutes = ((wordCountOf(article.summary, body) + 249) / 250).coerceAtLeast(1)
        val result = highlights.highlights(userId, article.title, body, minutes)
        return mapOf(
            "articleId" to article.id,
            "title" to article.title,
            "link" to article.link,
            "excerpts" to result.excerpts.map { mapOf("text" to it.text, "score" to it.score) },
            "available" to result.available,
        )
    }

    private fun owned(userId: UUID, articleId: String): ArticleEntity {
        val article = articles.findById(articleId).orElseThrow { notFound() }
        if (!subs.existsByUserIdAndFeedId(userId, article.feedId)) throw notFound()
        return article
    }

    private fun notFound() = ApiException(HttpStatus.NOT_FOUND, "Article not found")
}
