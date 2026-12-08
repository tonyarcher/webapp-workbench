package timesupapi.readingpage

import org.springframework.web.bind.annotation.DeleteMapping
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RestController
import timesupapi.feeds.OkBody
import timesupapi.platform.IdentityUser

@RestController
class ReadingPageController(private val user: IdentityUser, private val service: ReadingPageService) {
    @PostMapping("/reading-page", headers = ["X-Api-Version=1"])
    fun publish(@RequestBody body: PublishBody): PublishResult = service.publish(user.id, body)

    @GetMapping("/reading-page/mine", headers = ["X-Api-Version=1"])
    fun mine(): List<PublishedPageJson> = service.mine(user.id)

    @DeleteMapping("/reading-page/{slug}", headers = ["X-Api-Version=1"])
    fun revoke(@PathVariable slug: String): OkBody {
        service.revoke(user.id, slug)
        return OkBody()
    }
}
