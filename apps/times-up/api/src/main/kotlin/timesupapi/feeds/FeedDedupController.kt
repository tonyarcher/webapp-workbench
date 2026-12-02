package timesupapi.feeds

import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RestController

@RestController
class FeedDedupController(private val dedup: FeedDedupService) {
    @GetMapping("/feeds/duplicates", headers = ["X-Api-Version=1"])
    fun duplicates(): FeedDuplicatesJson = dedup.detect()

    @PostMapping("/feeds/merge", headers = ["X-Api-Version=1"])
    fun merge(@RequestBody body: FeedMergeBody): FeedMergeJson = dedup.merge(body)
}
