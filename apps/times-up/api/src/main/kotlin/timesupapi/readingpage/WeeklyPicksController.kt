package timesupapi.readingpage

import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RestController
import timesupapi.platform.IdentityUser

/** Authenticated weekly-picks management. The page itself is served by the
 *  existing public /reading/{slug} tokenized route. */
@RestController
class WeeklyPicksController(private val user: IdentityUser, private val service: WeeklyPicksService) {
    @GetMapping("/weekly-picks", headers = ["X-Api-Version=1"])
    fun status(): WeeklyPicksJson = service.status(user.id)

    @PostMapping("/weekly-picks/enable", headers = ["X-Api-Version=1"])
    fun enable(@RequestBody body: WeeklyPicksEnableBody): WeeklyPicksJson = service.enable(user.id, body.slug)

    @PostMapping("/weekly-picks/disable", headers = ["X-Api-Version=1"])
    fun disable() {
        service.disable(user.id)
    }

    @PostMapping("/weekly-picks/regenerate", headers = ["X-Api-Version=1"])
    fun regenerate(): WeeklyPicksJson = service.regenerate(user.id)
}
