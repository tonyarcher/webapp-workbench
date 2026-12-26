package timesupapi.corrections
import jakarta.validation.constraints.Max
import jakarta.validation.constraints.Min
import org.springframework.validation.annotation.Validated
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RequestParam
import org.springframework.web.bind.annotation.RestController
import timesupapi.feeds.SubscriptionRepo
import timesupapi.platform.IdentityUser

private const val DEFAULT_HOURS = 72L
private const val DEFAULT_LIMIT = 50

/** Correction and retraction radar (L5) over the reader's subscribed feeds. */
@Validated
@RestController
class CorrectionController(
    private val user: IdentityUser,
    private val subs: SubscriptionRepo,
    private val corrections: CorrectionService,
) {
    @GetMapping("/corrections", headers = ["X-Api-Version=1"])
    fun list(
        @RequestParam @Min(1) @Max(720) hours: Long?,
        @RequestParam @Min(1) @Max(100) limit: Int?,
    ): CorrectionListJson {
        val feedIds = subs.findFeedIdsByUserId(user.id)
        return CorrectionListJson(corrections.recent(feedIds, hours ?: DEFAULT_HOURS, limit ?: DEFAULT_LIMIT))
    }
}
