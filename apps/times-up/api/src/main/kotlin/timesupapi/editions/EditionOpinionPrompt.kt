package timesupapi.editions

private val OPINION_PROMPT_MARKERS: List<String> = listOf(
    "write a brief editorial opinion",
    "begin your response with the label",
    "do not invent facts beyond the summaries",
)
private val WHITESPACE_RUN: Regex = Regex("\\s+")

/** True when the reply echoes the instruction instead of answering it. */
internal fun echoesOpinionPrompt(text: String): Boolean {
    val normalized = text.lowercase().replace(WHITESPACE_RUN, " ").trim()
    return OPINION_PROMPT_MARKERS.any(normalized::contains)
}
