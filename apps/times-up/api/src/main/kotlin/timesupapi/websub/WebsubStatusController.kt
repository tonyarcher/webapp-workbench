package timesupapi.websub

import org.springframework.http.HttpStatus
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.RestController
import timesupapi.feeds.FeedRepo
import timesupapi.platform.ApiException
import java.util.UUID

/** Authenticated subscription status for one feed; "polling" when the hub is not used. */
@RestController
class WebsubStatusController(private val feeds: FeedRepo, private val subs: WebsubService) {
    @GetMapping("/feeds/{id}/websub", headers = ["X-Api-Version=1"])
    fun status(@PathVariable id: UUID): WebsubStatusJson {
        if (!feeds.existsById(id)) throw ApiException(HttpStatus.NOT_FOUND, "Feed not found")
        return subs.statusFor(id)
    }
}
