package timesupapi.facets
import org.springframework.data.domain.Page
import org.springframework.data.domain.PageRequest
import org.springframework.stereotype.Service
import timesupapi.articles.ArticleEntity
import timesupapi.articles.ArticleRepo
import timesupapi.articles.ArticleScope
import timesupapi.articles.ArticleSort
import timesupapi.articles.ArticleStateRepo
import timesupapi.articles.DefaultArticleFilter
import timesupapi.articles.SearchOperators
import timesupapi.articles.parseSearchQueryText
import timesupapi.clusters.ArticleTopicRepo
import timesupapi.feeds.FeedRepo
import timesupapi.feeds.FolderFeedRepo
import timesupapi.feeds.FolderRepo
import java.time.Instant
import java.util.UUID

private const val SCAN_MAX = 5000
private const val TOPIC_LIMIT = 15

private data class FacetLookups(
    val feedTitles: Map<UUID, String>,
    val folderTitles: Map<UUID, String>,
    val folderOfFeed: Map<UUID, List<UUID>>,
    val topicCounts: Map<String, Long>,
)

/**
 * Facet counts for the explorer (L3). The scan applies only the free-text
 * part of the query (facet-dimension operators stripped), capped at
 * SCAN_MAX rows; applying a facet value re-queries articles with that
 * operator composed in, so counts always describe the expandable set.
 */
@Service
class FacetService(
    private val articles: ArticleRepo,
    private val states: ArticleStateRepo,
    private val topics: ArticleTopicRepo,
    private val feeds: FeedRepo,
    private val folderFeeds: FolderFeedRepo,
    private val folders: FolderRepo,
) {
    fun facets(userId: UUID, query: String?): FacetResponseJson {
        val page = scanPage(userId, query)
        val found = page.content
        if (found.isEmpty()) return emptyResponse()
        val lookups = lookups(found)
        return FacetResponseJson(
            totalScanned = found.size,
            truncated = page.totalElements > found.size,
            dimensions = FacetCompute.compute(
                toScanRows(userId, found),
                lookups.topicCounts,
                lookups.feedTitles,
                lookups.folderTitles,
                lookups.folderOfFeed,
                Instant.now(),
            ),
        )
    }

    private fun emptyResponse(): FacetResponseJson = FacetResponseJson(
        0,
        false,
        FacetCompute.compute(emptyList(), emptyMap(), emptyMap(), emptyMap(), emptyMap(), Instant.now()),
    )

    private fun scanPage(userId: UUID, query: String?): Page<ArticleEntity> {
        val parsed = parseSearchQueryText(query ?: "")
        val base = parsed.copy(operators = SearchOperators(headlineOnly = parsed.operators.headlineOnly))
        val spec = DefaultArticleFilter.spec(userId, ArticleScope.All, false, ArticleSort.NEWEST, null, null, base)
        return articles.findAll(spec, PageRequest.of(0, SCAN_MAX))
    }

    private fun lookups(found: List<ArticleEntity>): FacetLookups {
        val feedIds = found.map { it.feedId }.distinct()
        val links = folderFeeds.findByFeedIdIn(feedIds)
        return FacetLookups(
            feedTitles = feeds.findAllById(feedIds).associate { it.id!! to it.title },
            folderTitles = folders.findAllById(links.map { it.folderId }.distinct()).associate { it.id!! to it.title },
            folderOfFeed = links.groupBy({ it.feedId }, { it.folderId }),
            topicCounts = topics.countByArticleIdIn(found.map { it.id }, PageRequest.of(0, TOPIC_LIMIT)).associate {
                it.topicKey to
                    it.cnt
            },
        )
    }

    private fun toScanRows(userId: UUID, found: List<ArticleEntity>): List<FacetScanRow> {
        val stateMap = states.findByUserIdAndArticleIdIn(userId, found.map { it.id }).associateBy { it.articleId }
        return found.map { article ->
            val state = stateMap[article.id]
            FacetScanRow(
                articleId = article.id,
                feedId = article.feedId,
                author = article.author,
                publishedAt = article.publishedAt,
                hasImage = !article.image.isNullOrBlank(),
                popularity = article.popularity,
                excerptLength = article.excerpt?.length ?: 0,
                starred = state?.starred ?: false,
                read = state?.read ?: false,
            )
        }
    }
}
