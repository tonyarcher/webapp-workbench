package timesupapi.editions

import com.fasterxml.jackson.databind.JsonNode
import timesupapi.ai.AiConfig
import timesupapi.ai.AiException
import timesupapi.ai.DecisionBackend
import timesupapi.ai.jsonBody

/** One verbatim candidate plus its Jev key-line score and original position. */
data class ScoredEditionExcerpt(val excerpt: EditionExcerptJson, val score: Double, val index: Int)

/** Jev's minute picks plus scores used to order/annotate the `five` tier. */
data class EditionKeyExcerptResult(val minute: List<EditionExcerptJson>, val scores: Map<EditionExcerptJson, Double>)

/**
 * K1 Jev-scored excerpts. One narrow extractive judgment per candidate
 * ("key line worth surfacing?"), mapped back to verbatim library text; no
 * generated prose, no payload logging. Candidates come from the `five`-tier
 * excerpt set, so a pick is always link-parity safe. The same pass scores the
 * `five` tier and selects the minute. Null means unavailable; the caller
 * falls back to deterministic tiering.
 */
object EditionKeyExcerpts {
    private const val SELECT_AT = 0.60

    /** Candidate excerpts for selection: exactly what the `five` tier can render. */
    fun candidatesOf(sections: List<EditionSectionJson>): List<EditionExcerptJson> =
        EditionTiering.tiersFor(sections).five.flatMap { it.items }

    /** Pure parse of Jev answers back to scored verbatim candidates. */
    fun scoreCandidates(candidates: List<EditionExcerptJson>, answers: JsonNode): List<ScoredEditionExcerpt> =
        candidates.mapIndexedNotNull { i, candidate ->
            val noul = answers.path(keyFor(i)).path("noul").asDouble(Double.NaN)
            if (noul.isFinite()) ScoredEditionExcerpt(candidate, noul.coerceIn(0.0, 1.0), i) else null
        }

    /** Pure parse of Jev answers back to verbatim candidates, best first, capped. */
    fun selectedKeyExcerpts(
        candidates: List<EditionExcerptJson>,
        answers: JsonNode,
        max: Int,
    ): List<EditionExcerptJson> = scoreCandidates(candidates, answers)
        .filter { it.score >= SELECT_AT }
        .sortedWith(compareByDescending<ScoredEditionExcerpt> { it.score }.thenBy { it.index })
        .take(max)
        .map { it.excerpt }

    fun keyFor(index: Int): String = "key_$index"

    /** One Jev pass: score `five` candidates and select minute key lines. */
    fun jevScore(
        backend: DecisionBackend?,
        config: AiConfig,
        sections: List<EditionSectionJson>,
        maxMinute: Int,
    ): EditionKeyExcerptResult? {
        if (backend == null || config.decisionApiKey.isBlank()) return null
        val candidates = candidatesOf(sections)
        if (candidates.isEmpty()) return null
        return try {
            val answers = backend.score(stateJson(candidates), questionsFor(candidates))
            val scored = scoreCandidates(candidates, answers)
            if (scored.isEmpty()) return null
            val minute = scored.filter { it.score >= SELECT_AT }
                .sortedWith(compareByDescending<ScoredEditionExcerpt> { it.score }.thenBy { it.index })
                .take(maxMinute)
                .map { it.excerpt }
            EditionKeyExcerptResult(minute, scored.associate { it.excerpt to it.score })
        } catch (_: AiException) {
            null
        } catch (_: RuntimeException) {
            null
        }
    }

    private fun stateJson(candidates: List<EditionExcerptJson>): String = jsonBody(
        mapOf("candidates" to candidates.map { mapOf("text" to it.text) }),
    )

    private fun questionsFor(candidates: List<EditionExcerptJson>): Map<String, Any> {
        val out = LinkedHashMap<String, Any>(candidates.size)
        candidates.forEachIndexed { i, _ ->
            out[keyFor(i)] = mapOf(
                "type" to "noul",
                "instructions" to "Is candidates[$i].text a key line worth surfacing in a news briefing?",
            )
        }
        return out
    }
}
