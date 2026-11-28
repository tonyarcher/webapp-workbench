package timesupapi.editions
import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.ObjectMapper
import org.springframework.data.domain.Sort
import org.springframework.http.HttpStatus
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
private const val MS_PER_HOUR = 3_600_000L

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
    fun list(@RequestParam(required = false) limit: String?): EditionListJson {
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

private val detailMapper = ObjectMapper()

private fun windowHoursOf(row: EditionEntity): Long =
    (row.windowEnd.toEpochMilli() - row.windowStart.toEpochMilli()) / MS_PER_HOUR

private fun EditionEntity.toDetail(): EditionDetailJson {
    val body = try {
        body?.let { detailMapper.readTree(it) }
    } catch (_: Exception) {
        null
    }
    val sections = body?.path("sections")?.takeIf { it.isArray }?.map(::detailSection) ?: emptyList()
    return EditionDetailJson(
        id = id,
        status = status,
        windowHours = windowHoursOf(this),
        generatedAt = createdAt.toEpochMilli(),
        model = model,
        opinion = body?.path("opinion")?.path("text")?.takeIf { it.isTextual }?.asText(),
        sections = sections,
        tiers = detailTiers(body?.path("tiers"), sections),
    )
}

private fun detailSection(node: JsonNode): EditionSectionJson = EditionSectionJson(
    id = node.path("id").asText(""),
    topic = node.path("topic").takeIf { it.isTextual }?.asText(),
    title = node.path("title").asText("(untitled)"),
    summary = node.path("summary").takeIf { it.isTextual }?.asText(),
    articleIds = node.path("articleIds").takeIf { it.isArray }?.map { it.asText() } ?: emptyList(),
    excerpts = node.path("excerpts").takeIf { it.isArray }?.map(::detailExcerpt) ?: emptyList(),
    scores = detailScores(node.path("scores")),
    delta = node.path("delta").takeIf { it.isTextual }?.asText(),
)

private fun detailExcerpt(node: JsonNode): EditionExcerptJson = EditionExcerptJson(
    articleId = node.path("articleId").asText(""),
    title = node.path("title").asText("(untitled)"),
    text = node.path("text").asText(""),
    score = node.path("score").takeIf { it.isNumber }?.asDouble()?.takeIf { it.isFinite() },
)

private fun detailScores(node: JsonNode): EditionSectionScoresJson? {
    if (!node.path("worthy").isNumber || !node.path("interest").isNumber) return null
    return EditionSectionScoresJson(
        node.path("worthy").asDouble(),
        node.path("interest").asDouble(),
        node.path("newness").takeIf { it.isNumber }?.asDouble(),
        node.path("popularity").takeIf { it.isNumber }?.asDouble(),
    )
}

/** Stored K1 tiers when present, recomputed from sections for legacy bodies. */
private fun detailTiers(node: JsonNode?, sections: List<EditionSectionJson>): EditionTiersJson =
    if (node != null && node.isObject) parseTiersJson(node) else EditionTiering.tiersFor(sections)

private fun EditionEntity.toMeta(): EditionMetaJson = EditionMetaJson(
    id = id,
    status = status,
    windowHours = windowHoursOf(this),
    generatedAt = createdAt.toEpochMilli(),
    createdAt = createdAt.toEpochMilli(),
    model = model,
)
