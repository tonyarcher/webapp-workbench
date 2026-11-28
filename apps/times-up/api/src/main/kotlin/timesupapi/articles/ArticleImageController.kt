package timesupapi.articles

import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RestController
import timesupapi.platform.IdentityUser

data class ArticleImageJson(val image: String?, val fetched: Boolean)

@RestController
class ArticleImageController(private val user: IdentityUser, private val service: ArticleImageService) {
    /**
     * Look up the publisher's advertised image for an article whose feed only
     * carried a feed icon. Fetching goes through the existing SSRF-safe page
     * fetcher; the result is stored on the article so the lookup happens once.
     */
    @PostMapping("/articles/{articleId}/image", headers = ["X-Api-Version=1"])
    fun image(@PathVariable articleId: String): ArticleImageJson {
        val result = service.findForUser(user.id, articleId)
        return ArticleImageJson(result.image, result.fetched)
    }
}
