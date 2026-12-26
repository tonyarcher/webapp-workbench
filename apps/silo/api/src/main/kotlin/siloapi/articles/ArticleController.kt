package siloapi.articles

import com.fasterxml.jackson.databind.ObjectMapper
import jakarta.validation.constraints.Max
import jakarta.validation.constraints.Min
import org.springframework.data.domain.PageRequest
import org.springframework.http.HttpStatus
import org.springframework.validation.annotation.Validated
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.RequestParam
import org.springframework.web.bind.annotation.RestController
import siloapi.web.ApiException
import java.util.UUID

/** Browser/API cache window for read-only metadata lists. */
private const val CACHE_CONTROL = "private, max-age=300"
private const val DEFAULT_LIMIT = 50
private const val MAX_LIMIT = 100
private const val DEFAULT_SINCE_HOURS = 168
private const val MIN_SINCE_HOURS = 1
private const val MAX_SINCE_HOURS = 720
private const val DEFAULT_PER_FEED_CAP = 2
private const val MIN_PER_FEED_CAP = 1
private const val MAX_PER_FEED_CAP = 10

@Validated
@RestController
class ArticleController(
    private val articles: ArticleRepo,
    private val picks: ArticlePicksService,
    private val mapper: ObjectMapper = ObjectMapper().findAndRegisterModules(),
) {
    @GetMapping("/articles", headers = ["X-Api-Version=1"])
    fun byFeed(
        @RequestParam feedId: String,
        @RequestParam(required = false) @Min(1) @Max(100) limit: Int?,
    ): List<ArticleJson> {
        val parsed = parseFeedId(feedId)
        val page = PageRequest.of(0, clampLimit(limit))
        val result = articles.findByFeedIdOrderByPublishedAtDesc(parsed, page).map { it.toJson() }
        return result
    }

    /** Most recent articles across all feeds (Times Up metadata, pulled to Silo). */
    @GetMapping("/articles/recent", headers = ["X-Api-Version=1"])
    fun recent(
        @RequestParam(required = false) @Min(1) @Max(100) limit: Int?,
    ): org.springframework.http.ResponseEntity<List<ArticleJson>> {
        val page = PageRequest.of(0, clampLimit(limit))
        val result = articles.findByOrderByPublishedAtDesc(page).map { it.toJson() }
        return org.springframework.http.ResponseEntity.ok()
            .header("Cache-Control", CACHE_CONTROL)
            .body(result)
    }

    /**
     * Ranked picks over all articles (or chosen feeds): deterministic
     * recency + term-overlap scoring copied from Times Up's SourcePickService.
     */
    @GetMapping("/articles/picks", headers = ["X-Api-Version=1"])
    fun rankedPicks(
        @RequestParam(required = false) terms: List<String>?,
        @RequestParam(required = false) feedIds: List<String>?,
        @RequestParam(required = false) @Min(1) @Max(720) sinceHours: Int?,
        @RequestParam(required = false) @Min(1) @Max(100) limit: Int?,
        @RequestParam(required = false) @Min(1) @Max(10) perFeedCap: Int?,
    ): org.springframework.http.ResponseEntity<List<ArticlePickJson>> {
        val parsedFeeds = (feedIds ?: emptyList()).map { parseFeedId(it) }
        val result = picks.picks(
            terms = terms ?: emptyList(),
            feedIds = parsedFeeds,
            sinceHours = (sinceHours ?: DEFAULT_SINCE_HOURS).coerceIn(MIN_SINCE_HOURS, MAX_SINCE_HOURS),
            limit = clampLimit(limit),
            perFeedCap = (perFeedCap ?: DEFAULT_PER_FEED_CAP).coerceIn(MIN_PER_FEED_CAP, MAX_PER_FEED_CAP),
        )
        return org.springframework.http.ResponseEntity.ok()
            .header("Cache-Control", CACHE_CONTROL)
            .body(trimToBytes(result))
    }

    private fun trimToBytes(items: List<ArticlePickJson>): List<ArticlePickJson> {
        val out = items.toMutableList()
        while (out.isNotEmpty() && mapper.writeValueAsBytes(out).size > MAX_PICKS_RESPONSE_BYTES) {
            out.removeLast()
        }
        return out
    }

    @GetMapping("/articles/{id}", headers = ["X-Api-Version=1"])
    fun one(@PathVariable id: String): ArticleJson {
        val article = articles.findById(id).orElseThrow { articleNotFound() }
        return article.toJson()
    }
}

private fun parseFeedId(raw: String): UUID = try {
    UUID.fromString(raw)
} catch (_: IllegalArgumentException) {
    throw ApiException(HttpStatus.BAD_REQUEST, "invalid feed id")
}

private fun articleNotFound(): ApiException = ApiException(HttpStatus.NOT_FOUND, "article not found")

private fun clampLimit(limit: Int?): Int = (limit ?: DEFAULT_LIMIT).coerceIn(1, MAX_LIMIT)
