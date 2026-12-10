package timesupapi.editions

import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.ObjectMapper
import java.util.UUID

/*
 * Wire DTOs for the editions slice. The persisted body stores `sections`
 * plus the K1 `tiers` built from them; reads reconstruct these shapes.
 */

data class EditionBuildJson(val id: UUID?, val status: String)

data class EditionSectionScoresJson(
    val worthy: Double,
    val interest: Double,
    val newness: Double? = null,
    val popularity: Double? = null,
)

data class EditionExcerptJson(
    val articleId: String,
    val title: String,
    val text: String,
    /** Jev key-line score for K1 tiers; null on legacy/section rows or when Jev is unavailable. */
    val score: Double? = null,
)

data class EditionSectionJson(
    val id: String,
    val topic: String? = null,
    val title: String,
    val summary: String? = null,
    val articleIds: List<String>,
    val excerpts: List<EditionExcerptJson> = emptyList(),
    val scores: EditionSectionScoresJson? = null,
    val delta: String? = null,
)

/** One tier section: a cited excerpt list plus the section it came from. */
data class EditionTierSectionJson(
    val id: String,
    val title: String,
    val topic: String? = null,
    val delta: String? = null,
    val items: List<EditionExcerptJson> = emptyList(),
)

/** K1 three tiers: `minute`, `five`, `deep`. */
data class EditionTiersJson(
    val minute: List<EditionTierSectionJson> = emptyList(),
    val five: List<EditionTierSectionJson> = emptyList(),
    val deep: List<EditionTierSectionJson> = emptyList(),
)

data class EditionDetailJson(
    val id: UUID?,
    val status: String,
    val windowHours: Long,
    val generatedAt: Long,
    val model: String?,
    val opinion: String?,
    val sections: List<EditionSectionJson>,
    val tiers: EditionTiersJson,
)

data class EditionMetaJson(
    val id: UUID?,
    val status: String,
    val windowHours: Long,
    val generatedAt: Long,
    val createdAt: Long,
    val model: String?,
)

data class EditionListJson(val editions: List<EditionMetaJson>)

/**
 * Ranked section bundle for client-side composing: the same clusters and
 * scores the server build uses, with capped excerpts, but no server LLM
 * call. Cite entries via fetch_body/story_coverage, then persist the
 * agent-composed paper with [PublishedSection].
 */
data class FrontPageSection(
    val id: String,
    val topic: String?,
    val title: String,
    val scores: EditionSectionScoresJson,
    val articles: List<FrontPageArticle>,
)

data class FrontPageArticle(
    val id: String,
    val title: String,
    val domain: String?,
    val author: String?,
    val publishedAt: Long,
    val excerpt: String,
)

/** One agent-composed section to persist. Titles and summaries are agent prose over cited library rows. */
data class PublishedSection(
    val title: String,
    val topic: String? = null,
    val summary: String? = null,
    val cited: List<PublishedCitation>,
)

data class PublishedCitation(val articleId: String, val articleTitle: String, val excerpt: String)

/** Parse a stored K1 `tiers` object (written by [EditionTiering]); missing pieces render empty. */
fun parseTiersJson(node: com.fasterxml.jackson.databind.JsonNode): EditionTiersJson = EditionTiersJson(
    minute = tierSectionsJson(node.path("minute")),
    five = tierSectionsJson(node.path("five")),
    deep = tierSectionsJson(node.path("deep")),
)

private fun tierSectionsJson(node: com.fasterxml.jackson.databind.JsonNode): List<EditionTierSectionJson> =
    if (!node.isArray) emptyList() else node.map(::tierSectionJson)

private fun tierSectionJson(node: com.fasterxml.jackson.databind.JsonNode): EditionTierSectionJson =
    EditionTierSectionJson(
        id = node.path("id").asText(""),
        title = node.path("title").asText("(untitled)"),
        topic = node.path("topic").takeIf { it.isTextual }?.asText(),
        delta = node.path("delta").takeIf { it.isTextual }?.asText(),
        items = node.path("items").takeIf { it.isArray }?.map(::excerptJson) ?: emptyList(),
    )

internal fun excerptJson(node: JsonNode): EditionExcerptJson = EditionExcerptJson(
    articleId = node.path("articleId").asText(""),
    title = node.path("title").asText("(untitled)"),
    text = node.path("text").asText(""),
    score = node.path("score").takeIf { it.isNumber }?.asDouble()?.takeIf { it.isFinite() },
)

private const val MS_PER_HOUR = 3_600_000L

private val detailMapper = ObjectMapper()

internal fun windowHoursOf(row: EditionEntity): Long =
    (row.windowEnd.toEpochMilli() - row.windowStart.toEpochMilli()) / MS_PER_HOUR

internal fun EditionEntity.toDetail(): EditionDetailJson {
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
    excerpts = node.path("excerpts").takeIf { it.isArray }?.map(::excerptJson) ?: emptyList(),
    scores = detailScores(node.path("scores")),
    delta = node.path("delta").takeIf { it.isTextual }?.asText(),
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

internal fun EditionEntity.toMeta(): EditionMetaJson = EditionMetaJson(
    id = id,
    status = status,
    windowHours = windowHoursOf(this),
    generatedAt = createdAt.toEpochMilli(),
    createdAt = createdAt.toEpochMilli(),
    model = model,
)
