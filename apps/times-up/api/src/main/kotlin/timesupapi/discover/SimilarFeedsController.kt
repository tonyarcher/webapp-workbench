package timesupapi.discover

import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.RestController
import timesupapi.platform.IdentityUser
import java.time.Instant
import java.util.UUID

@RestController
class SimilarFeedsController(private val user: IdentityUser, private val service: SimilarFeedsService) {
    @GetMapping("/feeds/{id}/similar", headers = ["X-Api-Version=1"])
    fun similar(@PathVariable id: UUID): SimilarFeedsJson = service.similar(user.id, id, Instant.now())
}
