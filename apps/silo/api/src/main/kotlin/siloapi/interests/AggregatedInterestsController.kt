package siloapi.interests

import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RestController

/** Anonymous all-readers interest aggregate for Eightball (#598). */
@RestController
class AggregatedInterestsController(private val aggregated: AggregatedInterestsService) {
    @GetMapping("/interests/aggregated", headers = ["X-Api-Version=1"])
    fun aggregated(): AggregatedInterestContext = aggregated.aggregated()
}
