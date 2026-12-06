package timesupapi.corrections

/** One detected correction signal in an article's text. */
data class CorrectionHit(val kind: String, val matched: String, val snippet: String)

/**
 * Deterministic correction/retraction patterns over title, summary, and
 * excerpt. Conservative by design: an update mention alone is not a
 * correction, and bare 'withdrawn' needs a story/article subject. Priority
 * is retraction > correction > clarification > update, searched in that
 * order across fields (title, then summary, then excerpt within a kind).
 * Mirrors services/corrections.ts on the client; keep the two in step.
 */
object CorrectionPatterns {
    private const val CONTEXT_CHARS = 60
    private const val MATCH_CAP = 80
    private val RETRACTION = Regex(
        """\bretract\w*\b|\b(?:story|article|report) (?:has been|was) withdrawn\b|\bwe (?:have )?withdrawn\b""",
        RegexOption.IGNORE_CASE,
    )
    private val CORRECTION =
        Regex(
            """\bcorrections?\s*:|\bcorrections? issued\b|\b(?:issued|makes?|made|publishes?) a corrections?\b|\bcorrects\b|\b(?:was|has been) corrected\b|\bcorrected\s*:|\berrata?\b""",
            RegexOption.IGNORE_CASE,
        )
    private val CLARIFICATION = Regex(
        """\bclarifications?\s*:|\bclarif\w*\s+that\b|\beditor'?s note\b|\ban earlier version\b|\bprevious version of (?:this|the) (?:article|story)\b""",
        RegexOption.IGNORE_CASE,
    )
    private val UPDATE = Regex(
        """^\s*updated?\s*:|\bthis (?:article|story) (?:has been|was) updated\b""",
        RegexOption.IGNORE_CASE,
    )

    private val KINDS: List<Pair<String, Regex>> = listOf(
        "retraction" to RETRACTION,
        "correction" to CORRECTION,
        "clarification" to CLARIFICATION,
        "update" to UPDATE,
    )

    fun detect(title: String, summary: String?, excerpt: String?): CorrectionHit? {
        val fields = listOfNotNull(title.takeIf { it.isNotBlank() }, summary, excerpt)
        for ((kind, pattern) in KINDS) {
            for (field in fields) {
                val match = pattern.find(field) ?: continue
                return CorrectionHit(kind, match.value.trim().take(MATCH_CAP), snippet(field, match.range))
            }
        }
        return null
    }

    private fun snippet(field: String, range: IntRange): String {
        val start = (range.first - CONTEXT_CHARS).coerceAtLeast(0)
        val end = (range.last + CONTEXT_CHARS + 1).coerceAtMost(field.length)
        val body = field.substring(start, end).replace(Regex("\\s+"), " ").trim()
        val prefix = if (start > 0) "…" else ""
        val suffix = if (end < field.length) "…" else ""
        return prefix + body + suffix
    }
}
