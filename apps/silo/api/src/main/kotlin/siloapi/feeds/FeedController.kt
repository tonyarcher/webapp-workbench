package siloapi.feeds

import org.springframework.http.HttpStatus
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.RestController
import siloapi.web.ApiException
import java.util.UUID

@RestController
class FeedController(private val feeds: FeedRepo) {
    @GetMapping("/feeds", headers = ["X-Api-Version=1"])
    fun list(): List<FeedJson> {
        val result = feeds.findAll().map { it.toJson() }
        return result
    }

    @GetMapping("/feeds/{id}", headers = ["X-Api-Version=1"])
    fun one(@PathVariable id: String): FeedJson {
        val parsed = parseId(id)
        val feed = feeds.findById(parsed).orElseThrow { feedNotFound() }
        return feed.toJson()
    }
}

private fun parseId(raw: String): UUID = try {
    UUID.fromString(raw)
} catch (_: IllegalArgumentException) {
    throw ApiException(HttpStatus.BAD_REQUEST, "invalid feed id")
}

private fun feedNotFound(): ApiException = ApiException(HttpStatus.NOT_FOUND, "feed not found")
