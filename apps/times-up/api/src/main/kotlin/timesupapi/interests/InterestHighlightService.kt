package timesupapi.interests

import org.springframework.stereotype.Service

data class InterestHighlight(val articleId: String, val why: String)

private const val MAX_HIGHLIGHT_CHARS = 200
private const val ELLIPSIS = "\u2026"

/**
 * R9 interest-linked extractive highlights: the first sentence of the
 * article text that literally mentions the matched interest, bounded for
 * lane display. When no sentence matches (topic-key matches often have
 * no literal term), the plain reason stands in.
 */
@Service
class InterestHighlightService {
    fun why(articleId: String, interest: String, text: String = ""): InterestHighlight =
        InterestHighlight(articleId, extract(text, interest) ?: fallback(interest))

    /**
     * The matching sentence, or null when none matches. Lane rows use
     * this directly so a failed extraction renders nothing instead of
     * duplicating the row's reason line.
     */
    fun extract(text: String, interest: String): String? = extractSentence(text, interest)

    private fun extractSentence(text: String, interest: String): String? {
        if (text.isBlank() || interest.isBlank()) return null
        val needle = interest.lowercase()
        val match = text.split(Regex("(?<=[.!?])\\s+")).firstOrNull {
            it.contains(needle, ignoreCase = true)
        } ?: return null
        return bound(match.trim())
    }

    private fun bound(sentence: String): String {
        if (sentence.length <= MAX_HIGHLIGHT_CHARS) return sentence
        return sentence.take(MAX_HIGHLIGHT_CHARS - ELLIPSIS.length) + ELLIPSIS
    }

    private fun fallback(interest: String): String = "Matches interest: $interest"
}
