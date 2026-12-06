package timesupapi.numbers
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RequestParam
import org.springframework.web.bind.annotation.RestController
import timesupapi.platform.IdentityUser

/** Numbers with receipts (M5) over the reader's subscribed feeds. */
@RestController
class NumbersController(private val user: IdentityUser, private val numbers: NumbersService) {
    @GetMapping("/numbers", headers = ["X-Api-Version=1"])
    fun list(@RequestParam hours: Long?, @RequestParam limit: Int?): NumbersResponseJson =
        numbers.recent(user.id, hours ?: DEFAULT_HOURS, limit ?: DEFAULT_LIMIT)

    private companion object {
        const val DEFAULT_HOURS = 72L
        const val DEFAULT_LIMIT = 50
    }
}
