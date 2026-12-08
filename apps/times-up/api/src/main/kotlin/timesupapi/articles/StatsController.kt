package timesupapi.articles

import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RequestParam
import org.springframework.web.bind.annotation.RestController
import timesupapi.platform.IdentityUser

@RestController
class StatsController(private val user: IdentityUser, private val service: StatsService) {
    @GetMapping("/articles/stats", headers = ["X-Api-Version=1"])
    fun stats(@RequestParam(required = false) zone: String?): StatsJson = service.stats(user.id, zone ?: "UTC")
}
