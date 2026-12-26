package timesupapi.entities
import jakarta.validation.constraints.Max
import jakarta.validation.constraints.Min
import org.springframework.validation.annotation.Validated
import org.springframework.web.bind.annotation.DeleteMapping
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestParam
import org.springframework.web.bind.annotation.RestController
import timesupapi.feeds.OkBody
import timesupapi.platform.IdentityUser

/** Entity dossier index and detail over the reader's library (M2). */
@Validated
@RestController
class EntityController(private val user: IdentityUser, private val entities: EntityService) {
    @GetMapping("/entities", headers = ["X-Api-Version=1"])
    fun index(@RequestParam @Min(1) @Max(100) limit: Int?): EntitiesIndexJson = entities.index(
        user.id,
        limit ?: DEFAULT_LIMIT,
    )

    @GetMapping("/entities/{key}", headers = ["X-Api-Version=1"])
    fun dossier(@PathVariable key: String): DossierJson = entities.dossier(user.id, key)

    @PostMapping("/entities/{key}/mute", headers = ["X-Api-Version=1"])
    fun mute(@PathVariable key: String): EntityMuteJson = entities.mute(user.id, key)

    @PostMapping("/entities/{key}/forget", headers = ["X-Api-Version=1"])
    fun forget(@PathVariable key: String): EntityMuteJson = entities.forget(user.id, key)

    @DeleteMapping("/entities/{key}/mute", headers = ["X-Api-Version=1"])
    fun unmute(@PathVariable key: String): OkBody {
        entities.unmute(user.id, key)
        return OkBody()
    }

    private companion object {
        const val DEFAULT_LIMIT = 50
    }
}
