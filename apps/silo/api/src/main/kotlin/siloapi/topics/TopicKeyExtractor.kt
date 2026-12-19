package siloapi.topics

import java.util.Locale

private const val MIN_WORD_LENGTH = 4
private const val MAX_KEYS_PER_ARTICLE = 12
private val TOKEN_SPLIT = Regex("[^a-z0-9]+")
private val STOPWORDS = setOf(
    "about", "across", "after", "against", "also", "amid", "among", "annual", "another",
    "around", "because", "been", "before", "being", "between", "breaking", "briefing", "business",
    "could", "daily", "does", "doing", "during", "early", "eight", "every", "first", "five",
    "follow", "from", "front", "have", "having", "headlines", "here", "into", "just", "latest",
    "live", "major", "many", "market", "more", "most", "much", "news", "next", "nine", "only",
    "other", "over", "report", "reports", "said", "says", "seven", "should", "show", "since",
    "some", "story", "than", "that", "their", "them", "then", "there", "these", "they", "this",
    "those", "three", "through", "today", "under", "update", "updates", "very", "video", "watch",
    "week", "weekly", "what", "when", "where", "which", "while", "will", "with", "would", "year",
    "years", "your",
)

/**
 * Derives compact topic keys from an article title at read time. Only the slim
 * article title is read; no body, summary, or excerpt is needed.
 */
object TopicKeyExtractor {
    fun keys(title: String?): List<String> {
        val tokens = title.orEmpty().lowercase(Locale.ROOT).split(TOKEN_SPLIT).filter { it.isNotEmpty() }
        val words = tokens.filter { it.length >= MIN_WORD_LENGTH && it !in STOPWORDS }.map { "word:$it" }
        val phrases = tokens.zipWithNext()
            .filter { (a, b) -> eligible(a) && eligible(b) }
            .map { (a, b) -> "phrase:$a $b" }
        // Phrases are more specific than single words, so they lead the bound.
        return (phrases + words).distinct().take(MAX_KEYS_PER_ARTICLE)
    }

    fun labelOf(topicKey: String): String {
        val raw = topicKey.substringAfter(':')
        return raw.replaceFirstChar { it.uppercase(Locale.ROOT) }.take(MAX_LABEL_CHARS)
    }

    private fun eligible(token: String): Boolean = token.length >= MIN_WORD_LENGTH && token !in STOPWORDS

    private const val MAX_LABEL_CHARS = 120
}
