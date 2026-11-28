package timesupapi.editions

import com.fasterxml.jackson.databind.JsonNode
import timesupapi.ai.AiConfig
import timesupapi.ai.AiException
import timesupapi.ai.DecisionBackend
import timesupapi.ai.jsonBody

/**
 * K1 "five Jev-selected key excerpts". One narrow extractive judgment per
 * candidate excerpt ("key line for a one-minute briefing?"), mapped back to
 * verbatim corpus text; no generated prose, no payload logging. Candidates
 * come from the `five`-tier excerpt set, so a pick is always link-parity
 * safe. [selectedKeyExcerpts] returns null when Jev is unconfigured, fails,
 * or yields nothing, and the caller falls back to deterministic tiering.
 */
object EditionKeyExcerpts {
    private const val SELECT_AT = 0.60

    /** Candidate excerpts for selection: exactly what the `five` tier can render. */
    fun candidatesOf(sections: List<EditionSectionJson>): List<EditionExcerptJson> =
        EditionTiering.tiersFor(sections).five.flatMap { it.items }

    /** Pure parse of Jev answers back to verbatim candidates, best first, capped. */
    fun selectedKeyExcerpts(
        candidates: List<EditionExcerptJson>,
        answers: JsonNode,
        max: Int,
    ): List<EditionExcerptJson> {
        data class Scored(val excerpt: EditionExcerptJson, val score: Double, val index: Int)
        return candidates.mapIndexedNotNull { i, candidate ->
            val noul = answers.path(keyFor(i)).path("noul").asDouble(Double.NaN)
            if (noul.isFinite() && noul >= SELECT_AT) Scored(candidate, noul, i) else null
        }.sortedWith(compareByDescending<Scored> { it.score }.thenBy { it.index })
            .take(max)
            .map { it.excerpt }
    }

    fun keyFor(index: Int): String = "key_$index"

    /** Ask Jev which candidates are key lines; null when unavailable or empty. */
    fun jevSelect(
        backend: DecisionBackend?,
        config: AiConfig,
        sections: List<EditionSectionJson>,
        max: Int,
    ): List<EditionExcerptJson>? {
        if (backend == null || config.decisionApiKey.isBlank()) return null
        val candidates = candidatesOf(sections)
        if (candidates.isEmpty()) return null
        return try {
            val answers = backend.score(stateJson(candidates), questionsFor(candidates))
            selectedKeyExcerpts(candidates, answers, max).takeIf { it.isNotEmpty() }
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
                "instructions" to "Is candidates[$i].text a key line worth surfacing in a one-minute news briefing?",
            )
        }
        return out
    }
}
