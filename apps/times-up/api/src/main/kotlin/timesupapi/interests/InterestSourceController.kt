package timesupapi.interests

import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RestController
import timesupapi.platform.IdentityUser

data class InterestSourceJson(
    val id: String,
    val label: String,
    val key: String,
    val host: String?,
    val feedId: String?,
    val resolved: Boolean,
    val validated: Boolean,
    val confidence: Double,
)

/** Full source profiles, separate from the weighted SOURCE interest signals. */
@RestController
class InterestSourceController(private val user: IdentityUser, private val service: InterestService) {
    @GetMapping("/interests/sources", headers = ["X-Api-Version=1"])
    fun list(): List<InterestSourceJson> = service.sources(user.id).map {
        InterestSourceJson(
            it.id.toString(),
            it.label,
            it.key,
            it.host,
            it.feedId?.toString(),
            it.resolved,
            it.validated,
            it.confidence,
        )
    }
}
