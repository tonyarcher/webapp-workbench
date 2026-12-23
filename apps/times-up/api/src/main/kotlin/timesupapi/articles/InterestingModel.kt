package timesupapi.articles

import kotlin.math.ceil
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/** Bounded title-based Interesting model, mirrored from the Times Up client. */
private const val MIN_WORD_LENGTH: Int = 3
private const val PERCENT: Int = 100
private const val KEEP_FRACTION_SPAN: Double = 0.9
private const val MIN_SCORE_SPAN: Double = 1.5
private const val SMALL_BATCH: Int = 10

const val DEFAULT_INTERESTING_STRICTNESS: Int = 50

private val WORD_SPLIT = Regex("[^a-z]+")

/** One row the model can judge: an id and the title words it learns from. */
data class InterestingItem(val id: String, val title: String)

/** Same small English glue-word set as the client; topic words must survive. */
private val STOPWORDS: Set<String> = setOf(
    "the", "a", "an", "and", "or", "of", "to", "in", "on", "for", "with", "at",
    "by", "from", "as", "is", "are", "was", "were", "be", "been", "it", "its",
    "this", "that", "these", "those", "you", "your", "we", "our", "he", "she",
    "they", "their", "his", "her", "but", "not", "no", "so", "if", "then",
    "than", "too", "very", "can", "will", "just", "about", "into", "over",
    "after", "before", "up", "out", "off", "vs",
)

/** Lowercase title tokens with stopwords and short tokens removed. */
fun extractWords(title: String): List<String> =
    title.lowercase().split(WORD_SPLIT).filter { it.length >= MIN_WORD_LENGTH && it !in STOPWORDS }

/** Average word weight over the title's tokens; 0 when nothing is known. */
fun interestingScore(title: String, wordMap: Map<String, Double>): Double {
    val tokens = extractWords(title)
    if (tokens.isEmpty()) return 0.0
    val sum = tokens.sumOf { wordMap[it] ?: 0.0 }
    return sum / tokens.size
}

/** Clamp any input to an integer 0...100; anything unexpected is the default. */
fun clampInterestingStrictness(raw: Double?): Int {
    if (raw == null || !raw.isFinite()) return DEFAULT_INTERESTING_STRICTNESS
    return min(PERCENT, max(0, raw.roundToInt()))
}

/** Fraction of positively scored rows a strictness keeps, before the floor. */
fun strictnessKeepFraction(strictness: Double?): Double =
    1.0 - (clampInterestingStrictness(strictness).toDouble() / PERCENT) * KEEP_FRACTION_SPAN

/** Absolute average-score floor for a strictness. */
fun strictnessMinScore(strictness: Double?): Double =
    (clampInterestingStrictness(strictness).toDouble() / PERCENT) * MIN_SCORE_SPAN

/**
 * Ranked Interesting subset: positives by score desc then id, the strictness
 * floor, then the top keep-fraction. Ten or fewer positives keep everything.
 */
fun selectInteresting(
    items: List<InterestingItem>,
    wordMap: Map<String, Double>,
    strictness: Double? = null,
): List<InterestingItem> {
    val scored = items
        .map { it to interestingScore(it.title, wordMap) }
        .filter { it.second > 0.0 }
        .sortedWith(compareByDescending<Pair<InterestingItem, Double>> { it.second }.thenBy { it.first.id })
    if (scored.size <= SMALL_BATCH) return scored.map { it.first }
    val floor = strictnessMinScore(strictness)
    val qualified = scored.filter { it.second >= floor }
    val keep = max(1, ceil(scored.size * strictnessKeepFraction(strictness)).toInt())
    return qualified.take(keep).map { it.first }
}
