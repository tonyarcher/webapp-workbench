package timesupapi.articles
import jakarta.validation.constraints.Pattern
import org.springframework.data.domain.PageRequest
import org.springframework.data.jpa.domain.Specification
import org.springframework.http.HttpStatus
import org.springframework.validation.annotation.Validated
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RequestParam
import org.springframework.web.bind.annotation.RestController
import timesupapi.clusters.TopicClusterMemberRepo
import timesupapi.clusters.TopicClusterRepo
import timesupapi.feeds.AffinityRepo
import timesupapi.platform.ApiException
import timesupapi.platform.IdentityUser

private const val SEARCH_WINDOW_MAX = 400
private const val SEARCH_WINDOW_FACTOR = 4
private const val NEED_WINDOW_MAX = 400
private const val NEED_WINDOW_FACTOR = 4

@Validated
@RestController
class ArticleListController(
    private val user: IdentityUser,
    private val listQuery: ArticleListQuery,
    private val states: ArticleStateRepo,
    private val scores: ArticleScoreRepo,
    private val affinity: AffinityRepo,
    private val clusterMembers: TopicClusterMemberRepo,
    private val clusters: TopicClusterRepo,
    private val searchMetrics: SearchMetricsRecorder,
) {
    @GetMapping("/articles", headers = ["X-Api-Version=1"])
    fun list(
        @RequestParam(required = false) scope: String?,
        @RequestParam(required = false) unreadOnly: String?,
        @RequestParam(required = false) sort: String?,
        @RequestParam(required = false) cursor: String?,
        @RequestParam(required = false) @Pattern(regexp = "[0-9]{1,3}") limit: String?,
        @RequestParam(required = false) since: String?,
        @RequestParam(required = false) q: String?,
    ): ArticlePageJson {
        val parsedScope = parseScope(scope)
        val articleSort = parseArticleSort(sort)
        val pageLimit = clampPageLimit(limit?.toDoubleOrNull())
        val parsedSearch = DefaultSearchRanker.parseQuery(q)
        if (DefaultSearchRanker.isEmptyQuery(parsedSearch)) return ArticlePageJson(emptyList(), null)
        val parsedCursor = if (parsedSearch == null) cursor?.let { decodeCursor(it) } else null
        val spec = DefaultArticleFilter.spec(
            user.id,
            parsedScope,
            unreadOnly == "1",
            articleSort,
            if (articleSort == ArticleSort.NEED) null else parsedCursor,
            DefaultSearchRanker.parseSince(since),
            parsedSearch,
        )
        return when {
            parsedSearch != null -> searchPage(spec, parsedSearch, pageLimit)
            articleSort == ArticleSort.NEED -> needPage(spec, pageLimit, parsedCursor)
            else -> cursorPage(spec, articleSort, pageLimit)
        }
    }

    private fun parseScope(scope: String?): ArticleScope = try {
        parseArticleScope(scope ?: "all")
    } catch (err: IllegalArgumentException) {
        throw ApiException(HttpStatus.BAD_REQUEST, err.message ?: "invalid scope", err)
    }

    private fun searchPage(
        spec: Specification<ArticleEntity>,
        search: ParsedSearchQuery,
        pageLimit: Int,
    ): ArticlePageJson {
        val windowSize = minOf(pageLimit * SEARCH_WINDOW_FACTOR, SEARCH_WINDOW_MAX)
        val started = System.nanoTime()
        val window = listQuery.findAll(
            spec,
            PageRequest.of(0, windowSize, DefaultSearchRanker.sortFor(ArticleSort.NEWEST)),
        )
        val ranked = DefaultSearchRanker.rank(window, search).take(pageLimit)
        val elapsedMs = (System.nanoTime() - started) / 1_000_000L
        searchMetrics.record(search, window.size >= windowSize, elapsedMs)
        val ctx = enrichContext(user.id, states, scores, affinity, clusterMembers, clusters, ranked)
        return ArticlePageJson(ranked.map { enrichedJson(it, ctx) }, null)
    }

    private fun cursorPage(spec: Specification<ArticleEntity>, sort: ArticleSort, pageLimit: Int): ArticlePageJson {
        val rows = listQuery.findAll(spec, PageRequest.of(0, pageLimit + 1, DefaultSearchRanker.sortFor(sort)))
        val hasMore = rows.size > pageLimit
        val page = rows.take(pageLimit)
        val ctx = enrichContext(user.id, states, scores, affinity, clusterMembers, clusters, page)
        return ArticlePageJson(
            page.map { enrichedJson(it, ctx) },
            nextCursor(page, hasMore, sort),
        )
    }

    private fun needPage(spec: Specification<ArticleEntity>, pageLimit: Int, cursor: CursorPayload?): ArticlePageJson {
        // NEED is ranked in memory from per-reader signals, so we bound it to the
        // newest NEED_WINDOW_MAX rows in scope. Pagination is offset-based within
        // that window only; articles older than the window are not considered.
        val windowSize = minOf(pageLimit * NEED_WINDOW_FACTOR, NEED_WINDOW_MAX)
        val window = listQuery.findAll(
            spec,
            PageRequest.of(0, windowSize, DefaultSearchRanker.sortFor(ArticleSort.NEWEST)),
        )
        if (window.isEmpty()) return ArticlePageJson(emptyList(), null)
        val ctx = enrichContext(user.id, states, scores, affinity, clusterMembers, clusters, window)
        val ranked = needRanked(window, ctx)
        val offset = cursor?.k?.toInt()?.coerceAtLeast(0) ?: 0
        val page = ranked.drop(offset).take(pageLimit)
        val next = if (offset + page.size >=
            ranked.size
        ) {
            null
        } else {
            encodeCursor((offset + page.size).toDouble(), "need")
        }
        return ArticlePageJson(page.map { enrichedJson(it, ctx) }, next)
    }
}
