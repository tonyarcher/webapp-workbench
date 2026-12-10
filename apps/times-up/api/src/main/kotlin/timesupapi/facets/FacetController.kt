package timesupapi.facets
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RequestParam
import org.springframework.web.bind.annotation.RestController
import timesupapi.platform.IdentityUser

/** Faceted exploration counts over the reader's library (L3). */
@RestController
class FacetController(private val user: IdentityUser, private val facets: FacetService) {
    @GetMapping("/articles/facets", headers = ["X-Api-Version=1"])
    fun facets(@RequestParam q: String?): FacetResponseJson = facets.facets(user.id, q ?: "")
}
