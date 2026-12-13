package eightballapi.web

import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RestController
import java.util.UUID

data class MeBody(val id: UUID, val username: String?)

/** The signed-in workbench identity as this service sees it (S8 session). */
@RestController
@RequestMapping("/api/v1", headers = ["X-Api-Version=1"])
class MeController(private val identity: IdentityUser) {
    @GetMapping("/me")
    fun me(): MeBody = MeBody(identity.id, identity.username)
}
