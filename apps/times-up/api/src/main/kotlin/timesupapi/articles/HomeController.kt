package timesupapi.articles

import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RestController
import timesupapi.platform.IdentityUser

@RestController
class HomeController(private val user: IdentityUser, private val service: HomeService) {
    @PostMapping("/articles/home", headers = ["X-Api-Version=1"])
    fun home(@RequestBody body: HomeRequest): HomeJson = service.build(user.id, body)
}
