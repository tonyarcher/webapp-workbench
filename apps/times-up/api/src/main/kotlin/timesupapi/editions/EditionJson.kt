package timesupapi.editions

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

private fun excerptJson(node: com.fasterxml.jackson.databind.JsonNode): EditionExcerptJson = EditionExcerptJson(
    articleId = node.path("articleId").asText(""),
    title = node.path("title").asText("(untitled)"),
    text = node.path("text").asText(""),
    score = node.path("score").takeIf { it.isNumber }?.asDouble()?.takeIf { it.isFinite() },
)
