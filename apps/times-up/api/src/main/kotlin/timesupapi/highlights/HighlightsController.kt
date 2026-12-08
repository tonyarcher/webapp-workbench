package timesupapi.highlights

import org.springframework.web.bind.annotation.DeleteMapping
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PatchMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RestController
import timesupapi.feeds.OkBody
import timesupapi.platform.IdentityUser
import java.util.UUID

@RestController
class HighlightsController(private val user: IdentityUser, private val service: HighlightsService) {
    @GetMapping("/articles/{id}/highlights", headers = ["X-Api-Version=1"])
    fun list(@PathVariable id: String): List<HighlightJson> = service.listByArticle(user.id, id)

    @PostMapping("/articles/{id}/highlights", headers = ["X-Api-Version=1"])
    fun create(@PathVariable id: String, @RequestBody body: CreateHighlightBody): HighlightJson =
        service.create(user.id, id, body)

    @PatchMapping("/articles/{id}/highlights/{hid}", headers = ["X-Api-Version=1"])
    fun update(
        @PathVariable id: String,
        @PathVariable hid: UUID,
        @RequestBody body: UpdateHighlightBody,
    ): HighlightJson = service.update(user.id, id, hid, body)

    @DeleteMapping("/articles/{id}/highlights/{hid}", headers = ["X-Api-Version=1"])
    fun delete(@PathVariable id: String, @PathVariable hid: UUID): OkBody {
        service.delete(user.id, id, hid)
        return OkBody()
    }

    @GetMapping("/highlights", headers = ["X-Api-Version=1"])
    fun notes(): List<NoteJson> = service.notes(user.id)
}
