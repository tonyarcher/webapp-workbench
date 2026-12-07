package timesupapi.articles
import org.springframework.data.domain.Sort
import org.springframework.http.HttpStatus
import timesupapi.platform.ApiException

/**
 * Query-side search behavior: parsing the request, choosing the sort, and
 * ranking in-memory matches. Every member has a default, so a test can
 * override just the step it cares about.
 */
interface SearchRanker {
    fun parseSince(since: String?): Long? {
        if (since == null) return null
        return since.toDoubleOrNull()?.toLong() ?: throw ApiException(HttpStatus.BAD_REQUEST, "invalid since")
    }

    fun parseQuery(q: String?): ParsedSearchQuery? =
        q?.trim()?.takeIf { it.isNotEmpty() }?.let { parseSearchQueryText(it) }

    fun isEmptyQuery(search: ParsedSearchQuery?): Boolean =
        search != null && search.tokens.isEmpty() && !search.hasAnyOperator()

    fun sortFor(sort: ArticleSort): Sort = when (sort) {
        ArticleSort.OLDEST -> Sort.by("publishedAt").ascending().and(Sort.by("id").ascending())
        ArticleSort.HOT -> Sort.by("hot").descending().and(Sort.by("id").descending())
        ArticleSort.NEWEST, ArticleSort.NEED -> Sort.by("publishedAt").descending().and(Sort.by("id").descending())
    }

    fun rank(rows: List<ArticleListRow>, search: ParsedSearchQuery): List<ArticleListRow> {
        if (search.tokens.isEmpty()) return rows.sortedWith(NEWEST_FIRST)
        return rows.map { it to scoreArticle(it, search.tokens) }
            .sortedWith(
                compareByDescending<Pair<ArticleListRow, Int>> { it.second }
                    .thenByDescending { it.first.publishedAt }
                    .thenByDescending { it.first.id },
            )
            .map { it.first }
    }
}

/** The real ranker; inject [SearchRanker] where a fake is useful. */
object DefaultSearchRanker : SearchRanker

private val NEWEST_FIRST: Comparator<ArticleListRow> =
    compareByDescending<ArticleListRow> { it.publishedAt }.thenByDescending { it.id }

private fun fieldHits(field: String?, token: String): Boolean {
    val f = field?.lowercase() ?: return false
    return f.contains(token)
}

private fun scoreArticle(article: ArticleListRow, tokens: List<String>): Int {
    var score = 0
    for (token in tokens) {
        if (fieldHits(article.title, token)) score += SCORE_TITLE
        if (fieldHits(article.author, token)) score += SCORE_AUTHOR
        if (fieldHits(article.summary, token)) score += SCORE_SUMMARY
        if (fieldHits(article.excerpt, token)) score += SCORE_OTHER
        if (fieldHits(article.domain, token)) score += SCORE_OTHER
        if (fieldHits(article.link, token)) score += SCORE_OTHER
    }
    return score
}

private const val SCORE_TITLE = 5
private const val SCORE_AUTHOR = 3
private const val SCORE_SUMMARY = 2
private const val SCORE_OTHER = 1
