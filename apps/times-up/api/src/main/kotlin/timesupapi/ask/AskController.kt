package timesupapi.ask

import org.springframework.http.HttpStatus
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RequestMethod
import org.springframework.web.bind.annotation.RestController
import timesupapi.articles.ArticleScope
import timesupapi.articles.parseArticleScope
import timesupapi.platform.ApiException
import timesupapi.platform.IdentityUser

const val ASK_DEFAULT_LIMIT: Int = 8

data class AskRequest(
    val question: String,
    val scope: String? = null,
    val fromMs: Long? = null,
    val toMs: Long? = null,
    val limit: Int? = null,
)

data class AskResult(
    val articleId: String,
    val title: String,
    val text: String,
    val score: Double,
    val link: String? = null,
    val feedTitle: String? = null,
    val publishedAt: Long? = null,
)

data class AskResponse(val question: String, val results: List<AskResult>)

@RestController
class AskController(private val user: IdentityUser, private val service: AskService) {
    @RequestMapping("/ask", method = [RequestMethod.QUERY, RequestMethod.POST], headers = ["X-Api-Version=1"])
    fun ask(@RequestBody body: AskRequest): AskResponse {
        val q = body.question.trim()
        if (q.isEmpty()) throw ApiException(HttpStatus.BAD_REQUEST, "question required")
        val scope = parseAskScope(body.scope)
        val results = service.ask(user.id, q, scope, body.fromMs, body.toMs, body.limit ?: ASK_DEFAULT_LIMIT)
        return AskResponse(q, results)
    }

    private fun parseAskScope(raw: String?): ArticleScope = try {
        parseArticleScope(raw?.takeIf { it.isNotBlank() } ?: "all")
    } catch (err: IllegalArgumentException) {
        throw ApiException(HttpStatus.BAD_REQUEST, err.message ?: "invalid scope", err)
    }
}
