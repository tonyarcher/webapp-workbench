package timesupapi.ai

import com.fasterxml.jackson.databind.JsonNode

internal fun stateFor(title: String?, candidates: List<HighlightCandidate>): String = jsonBody(
    mapOf(
        "title" to (title ?: ""),
        "sentences" to candidates.mapIndexed { i, candidate -> mapOf("index" to i, "text" to candidate.text) },
    ),
)

internal fun questionsFor(count: Int): Map<String, Any> = (0 until count).associate { i ->
    "sentence_$i" to mapOf(
        "type" to "noul",
        "instructions" to "Is sentences[$i].text essential to understanding this text?",
    )
}

internal fun selectSentences(
    candidates: List<HighlightCandidate>,
    answers: JsonNode,
    length: SummaryLength,
): List<String> {
    val cap = when (length) {
        SummaryLength.BRIEF -> CAP_BRIEF
        SummaryLength.STANDARD -> CAP_STANDARD
        SummaryLength.DEEP -> CAP_DEEP
    }
    val scored = candidates.mapIndexed { i, candidate ->
        candidate to answers.path("sentence_$i").path("noul").asDouble(Double.NaN)
    }
    val finite = scored.filter { it.second.isFinite() }.sortedByDescending { it.second }
    val picked = (finite.ifEmpty { scored }).take(cap)
    return picked.sortedBy { it.first.index }.map { it.first.text }
}
