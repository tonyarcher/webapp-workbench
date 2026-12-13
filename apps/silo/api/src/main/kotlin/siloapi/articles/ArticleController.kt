package siloapi.articles

import org.springframework.data.domain.PageRequest
import org.springframework.http.HttpStatus
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.RequestParam
import org.springframework.web.bind.annotation.RestController
import siloapi.web.ApiException
import java.util.UUID

private const val DEFAULT_LIMIT = 50
private const val MAX_LIMIT = 100

@RestController
class ArticleController(private val articles: ArticleRepo) {
    @GetMapping("/articles", headers = ["X-Api-Version=1"])
    fun byFeed(@RequestParam feedId: String, @RequestParam(required = false) limit: Int?): List<ArticleJson> {
        val parsed = parseFeedId(feedId)
        val page = PageRequest.of(0, clampLimit(limit))
        val result = articles.findByFeedIdOrderByPublishedAtDesc(parsed, page).map { it.toJson() }
        return result
    }

    /** Most recent articles across all feeds (Times Up metadata, pulled to Silo). */
    @GetMapping("/articles/recent", headers = ["X-Api-Version=1"])
    fun recent(@RequestParam(required = false) limit: Int?): List<ArticleJson> {
        val page = PageRequest.of(0, clampLimit(limit))
        val result = articles.findByOrderByPublishedAtDesc(page).map { it.toJson() }
        return result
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
