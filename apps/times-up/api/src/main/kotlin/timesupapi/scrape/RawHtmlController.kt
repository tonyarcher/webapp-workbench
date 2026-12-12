package timesupapi.scrape
import org.springframework.http.HttpStatus
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RestController
import timesupapi.fetch.PageFetcher
import timesupapi.platform.ApiException

data class RawHtmlBody(val url: String? = null)

data class RawHtmlResult(val html: String, val finalUrl: String)

/** Raw page HTML (scripts intact) for the in-browser renderer. Preview strips scripts; this must not. */
@RestController
class RawHtmlController(private val pages: PageFetcher) {
    @PostMapping("/sources/raw-html", headers = ["X-Api-Version=1"])
    fun rawHtml(@RequestBody body: RawHtmlBody): RawHtmlResult {
        val target = ScrapeFetch.target(body.url)
        val html = try {
            pages.fetchHtml(target)
        } catch (err: IllegalStateException) {
            throw ApiException(HttpStatus.BAD_REQUEST, "Could not fetch page: ${err.message ?: "error"}", err)
        }
        return RawHtmlResult(html = html, finalUrl = target)
    }
}
