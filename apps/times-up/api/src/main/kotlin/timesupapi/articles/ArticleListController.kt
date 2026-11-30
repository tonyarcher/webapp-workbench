package timesupapi.articles
import org.springframework.data.domain.PageRequest
import org.springframework.data.domain.Sort
import org.springframework.data.jpa.domain.Specification
import org.springframework.http.HttpStatus
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RequestParam
import org.springframework.web.bind.annotation.RestController
import timesupapi.clusters.TopicClusterMemberRepo
import timesupapi.clusters.TopicClusterRepo
import timesupapi.editions.affinityKeys
import timesupapi.feeds.AffinityId
import timesupapi.feeds.AffinityRepo
import timesupapi.platform.ApiException
import timesupapi.platform.IdentityUser
import java.time.Instant

private const val SEARCH_WINDOW_MAX = 400
private const val SEARCH_WINDOW_FACTOR = 4
private const val NEED_WINDOW_MAX = 400
private const val NEED_WINDOW_FACTOR = 4
private const val SCORE_TITLE = 5
private const val SCORE_AUTHOR = 3
private const val SCORE_SUMMARY = 2
private const val SCORE_OTHER = 1

@RestController
class ArticleListController(
    private val user: IdentityUser,
    private val listQuery: ArticleListQuery,
    private val states: ArticleStateRepo,
    private val scores: ArticleScoreRepo,
    private val affinity: AffinityRepo,
    private val clusterMembers: TopicClusterMemberRepo,
    private val clusters: TopicClusterRepo,
) {
    @GetMapping("/articles", headers = ["X-Api-Version=1"])
    fun list(
        @RequestParam(required = false) scope: String?,
        @RequestParam(required = false) unreadOnly: String?,
        @RequestParam(required = false) sort: String?,
        @RequestParam(required = false) cursor: String?,
        @RequestParam(required = false) limit: String?,
        @RequestParam(required = false) since: String?,
        @RequestParam(required = false) q: String?,
    ): ArticlePageJson {
        val parsedScope = parseScope(scope)
        val articleSort = parseArticleSort(sort)
        val pageLimit = clampPageLimit(limit?.toDoubleOrNull())
        val parsedSearch = parseQuery(q)
        if (isEmptyQuery(parsedSearch)) return ArticlePageJson(emptyList(), null)
        val parsedCursor = if (parsedSearch == null) cursor?.let { decodeCursor(it) } else null
        val spec = articleSpec(
            user.id,
            parsedScope,
            unreadOnly == "1",
            articleSort,
            if (articleSort == ArticleSort.NEED) null else parsedCursor,
            parseSince(since),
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
        val window = listQuery.findAll(spec, PageRequest.of(0, windowSize, sortFor(ArticleSort.NEWEST)))
        val ranked = rankSearchResults(window, search).take(pageLimit)
        val stateMap = stateMapFor(ranked)
        val scoreMap = scoreMapFor(ranked)
        val affinityMap = affinityMapFor(ranked)
        val clusterMap = clusterInfoMapFor(ranked.map { it.id })
        return ArticlePageJson(ranked.map { pageJson(it, stateMap, scoreMap, affinityMap, clusterMap) }, null)
    }

    private fun cursorPage(spec: Specification<ArticleEntity>, sort: ArticleSort, pageLimit: Int): ArticlePageJson {
        val rows = listQuery.findAll(spec, PageRequest.of(0, pageLimit + 1, sortFor(sort)))
        val hasMore = rows.size > pageLimit
        val page = rows.take(pageLimit)
        val stateMap = stateMapFor(page)
        val scoreMap = scoreMapFor(page)
        val affinityMap = affinityMapFor(page)
        val clusterMap = clusterInfoMapFor(page.map { it.id })
        return ArticlePageJson(
            page.map { pageJson(it, stateMap, scoreMap, affinityMap, clusterMap) },
            nextCursor(page, hasMore, sort),
        )
    }

    private fun needPage(spec: Specification<ArticleEntity>, pageLimit: Int, cursor: CursorPayload?): ArticlePageJson {
        // NEED is ranked in memory from per-reader signals, so we bound it to the
        // newest NEED_WINDOW_MAX rows in scope. Pagination is offset-based within
        // that window only; articles older than the window are not considered.
        val windowSize = minOf(pageLimit * NEED_WINDOW_FACTOR, NEED_WINDOW_MAX)
        val window = listQuery.findAll(spec, PageRequest.of(0, windowSize, sortFor(ArticleSort.NEWEST)))
        if (window.isEmpty()) return ArticlePageJson(emptyList(), null)
        val stateMap = stateMapFor(window)
        val scoreMap = scoreMapFor(window)
        val affinityMap = affinityMapFor(window)
        val clusterMap = clusterInfoMapFor(window.map { it.id })
        val now = Instant.now().toEpochMilli()
        val ranked = window.sortedWith(
            compareByDescending<ArticleListRow> {
                needScore(
                    unread = stateMap[it.id]?.read != true,
                    affinity = affinityFor(it, affinityMap),
                    clusterGrowth = clusterMap[it.id]?.growth ?: 0.0,
                    worthy = scoreMap[it.id]?.worthy ?: 0.0,
                    interest = scoreMap[it.id]?.interest ?: 0.0,
                    publishedMs = it.publishedAt.toEpochMilli(),
                    nowMs = now,
                )
            }.thenByDescending { it.publishedAt.toEpochMilli() }.thenByDescending { it.id },
        )
        val offset = cursor?.k?.toInt()?.coerceAtLeast(0) ?: 0
        val page = ranked.drop(offset).take(pageLimit)
        val atWindowEnd = offset + page.size >= ranked.size
        val next = if (atWindowEnd) null else encodeCursor((offset + page.size).toDouble(), "need")
        return ArticlePageJson(page.map { pageJson(it, stateMap, scoreMap, affinityMap, clusterMap) }, next)
    }

    private fun pageJson(
        row: ArticleListRow,
        stateMap: Map<String, ArticleStateEntity>,
        scoreMap: Map<String, ArticleScoreEntity>,
        affinityMap: Map<String, Float>,
        clusterMap: Map<String, ClusterHead>,
    ): ArticleJson {
        val cluster = clusterMap[row.id]
        return row.toJson(
            stateMap[row.id],
            scoreMap[row.id],
            cluster?.label,
            cluster?.growth,
            affinityFor(row, affinityMap),
        )
    }

    private fun stateMapFor(rows: List<ArticleListRow>): Map<String, ArticleStateEntity> =
        states.findByUserIdAndArticleIdIn(user.id, rows.map { it.id }).associateBy { it.articleId }

    private fun scoreMapFor(rows: List<ArticleListRow>): Map<String, ArticleScoreEntity> {
        val ids = rows.map { it.id }
        if (ids.isEmpty()) return emptyMap()
        return scores.findAllById(ids).associateBy { it.articleId }
    }

    private fun affinityMapFor(rows: List<ArticleListRow>): Map<String, Float> {
        val keys = rows.flatMapTo(mutableSetOf()) { affinityKeys(it.feedId, it.domain, it.author) }
        if (keys.isEmpty()) return emptyMap()
        return affinity.findAllById(keys.map { AffinityId(user.id, it) }).associate { it.key to it.value }
    }

    private data class ClusterHead(val label: String, val growth: Double)

    private fun clusterInfoMapFor(articleIds: List<String>): Map<String, ClusterHead> {
        if (articleIds.isEmpty()) return emptyMap()
        val members = clusterMembers.findByArticleIdIn(articleIds)
        if (members.isEmpty()) return emptyMap()
        val clusterById = clusters.findAllById(members.map { it.clusterId }.toSet()).associateBy { it.id }
        val out = mutableMapOf<String, ClusterHead>()
        for (member in members) {
            val cluster = clusterById[member.clusterId] ?: continue
            val prev = out[member.articleId]
            if (prev == null || cluster.growthRate > prev.growth) {
                out[member.articleId] = ClusterHead(cluster.label, cluster.growthRate)
            }
        }
        return out
    }

    private fun affinityFor(article: ArticleListRow, affinityMap: Map<String, Float>): Double =
        affinityKeys(article.feedId, article.domain, article.author).sumOf { (affinityMap[it] ?: 0f).toDouble() }
}

private fun parseSince(since: String?): Long? {
    if (since == null) return null
    return since.toDoubleOrNull()?.toLong() ?: throw ApiException(HttpStatus.BAD_REQUEST, "invalid since")
}

private fun parseQuery(q: String?): ParsedSearchQuery? =
    q?.trim()?.takeIf { it.isNotEmpty() }?.let { parseSearchQueryText(it) }

private fun isEmptyQuery(search: ParsedSearchQuery?): Boolean =
    search != null && search.tokens.isEmpty() && !search.hasAnyOperator()

private fun sortFor(sort: ArticleSort): Sort = when (sort) {
    ArticleSort.OLDEST -> Sort.by("publishedAt").ascending().and(Sort.by("id").ascending())
    ArticleSort.HOT -> Sort.by("hot").descending().and(Sort.by("id").descending())
    ArticleSort.NEWEST, ArticleSort.NEED -> Sort.by("publishedAt").descending().and(Sort.by("id").descending())
}

private val NEWEST_FIRST: Comparator<ArticleListRow> =
    compareByDescending<ArticleListRow> { it.publishedAt }.thenByDescending { it.id }

private fun fieldHits(field: String?, token: String): Boolean {
    val f = field?.lowercase() ?: return false
    return f.contains(token)
}

private fun rankSearchResults(rows: List<ArticleListRow>, search: ParsedSearchQuery): List<ArticleListRow> {
    if (search.tokens.isEmpty()) return rows.sortedWith(NEWEST_FIRST)
    return rows.map { it to scoreArticle(it, search.tokens) }
        .sortedWith(
            compareByDescending<Pair<ArticleListRow, Int>> { it.second }
                .thenByDescending { it.first.publishedAt }
                .thenByDescending { it.first.id },
        )
        .map { it.first }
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
