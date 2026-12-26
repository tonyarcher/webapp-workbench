package timesupapi.interests

import jakarta.validation.constraints.Max
import jakarta.validation.constraints.Min
import org.springframework.validation.annotation.Validated
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RequestParam
import org.springframework.web.bind.annotation.RestController
import timesupapi.platform.IdentityUser

data class InterestActionJson(
    val kind: String,
    val state: String,
    val processed: Int,
    val total: Int,
    val durationMs: Long,
    val createdAt: Long,
)

@Validated
@RestController
class InterestActionController(private val user: IdentityUser, private val actions: InterestActionLogService) {
    @GetMapping("/interests/actions", headers = ["X-Api-Version=1"])
    fun list(@RequestParam(required = false) @Min(0) @Max(50) limit: Int?): List<InterestActionJson> =
        actions.recent(user.id, limit ?: DEFAULT_ACTION_LIMIT).map {
            InterestActionJson(it.kind, it.state, it.processed, it.total, it.durationMs, it.createdAt.toEpochMilli())
        }

    private companion object {
        const val DEFAULT_ACTION_LIMIT = 20
    }
}
