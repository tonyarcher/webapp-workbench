package timesupapi.feeds

import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RestController

/** Preview a feed's quality before subscribing. */
@RestController
class FeedPreviewController(private val service: FeedPreviewService) {
    @PostMapping("/feeds/preview", headers = ["X-Api-Version=1"])
    fun preview(@RequestBody body: FeedPreviewBody): FeedPreviewJson = service.preview(body.url)
}
