package timesupapi.editions
import jakarta.validation.constraints.Pattern
import org.springframework.data.domain.Sort
import org.springframework.http.HttpStatus
import org.springframework.validation.annotation.Validated
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestParam
import org.springframework.web.bind.annotation.RestController
import timesupapi.articles.clampPageLimit
import timesupapi.platform.ApiException
import timesupapi.platform.IdentityUser
import java.util.UUID
import timesupapi.editions.EDITION_READY as READY_STATUS

/** Edition window bounds, in hours (168 is one week). */
private const val MIN_WINDOW_HOURS = 1
private const val MAX_WINDOW_HOURS = 168

@Validated
@RestController
class EditionController(
    private val user: IdentityUser,
    private val service: EditionService,
    private val editions: EditionRepo,
) {
    /**
     * Builds an edition synchronously. Model calls may take ~1-2 min;
     * callers should allow a long timeout.
     */
    @PostMapping("/editions/build", headers = ["X-Api-Version=1"])
    fun build(
        @RequestParam(required = false) windowHours: String?,
        @RequestParam(required = false) sectionCount: String?,
    ): EditionBuildJson {
        val row = service.buildEdition(user.id, parseWindowHours(windowHours), parseSectionCount(sectionCount))
        return EditionBuildJson(row.id, row.status)
    }

    @GetMapping("/editions/latest", headers = ["X-Api-Version=1"])
    fun latest(): EditionDetailJson {
        val row = editions.findTopByUserIdAndStatusOrderByCreatedAtDesc(user.id, READY_STATUS)
            ?: throw ApiException(HttpStatus.NOT_FOUND, "no edition yet")
        return row.toDetail()
    }

    @GetMapping("/editions/{id}", headers = ["X-Api-Version=1"])
    fun byId(@PathVariable id: UUID): EditionDetailJson {
        val row = editions.findById(id).orElse(null)?.takeIf { it.userId == user.id }
            ?: throw ApiException(HttpStatus.NOT_FOUND, "no such edition")
        return row.toDetail()
    }

    @GetMapping("/editions", headers = ["X-Api-Version=1"])
    fun list(@RequestParam(required = false) @Pattern(regexp = "[0-9]{1,3}") limit: String?): EditionListJson {
        val take = clampPageLimit(limit?.toDoubleOrNull())
        val rows = editions.findByUserId(user.id, Sort.by("createdAt").descending()).take(take)
        return EditionListJson(rows.map { it.toMeta() })
    }
}

private fun parseWindowHours(raw: String?): Long {
    if (raw == null) return EDITION_DEFAULT_WINDOW_HOURS
    val hours = raw.toLongOrNull() ?: throw ApiException(HttpStatus.BAD_REQUEST, "invalid windowHours")
    if (hours < MIN_WINDOW_HOURS ||
        hours > MAX_WINDOW_HOURS
    ) {
        throw ApiException(HttpStatus.BAD_REQUEST, "invalid windowHours")
    }
    return hours
}

private fun parseSectionCount(raw: String?): Int {
    if (raw == null) return EDITION_MAX_SECTIONS
    val count = raw.toIntOrNull() ?: throw ApiException(HttpStatus.BAD_REQUEST, "invalid sectionCount")
    if (count < 1 || count > EDITION_MAX_SECTIONS) throw ApiException(HttpStatus.BAD_REQUEST, "invalid sectionCount")
    return count
}
