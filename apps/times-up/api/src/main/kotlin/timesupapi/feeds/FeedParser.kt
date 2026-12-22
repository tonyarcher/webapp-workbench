package timesupapi.feeds
import org.w3c.dom.Document
import timesupapi.platform.safeHttpUrl
import timesupapi.platform.stripHtml

/** Stored summaries are truncated to one short paragraph. */
private const val SUMMARY_CHARS = 500

/** Longer text is content, even when it opens with "subscribe" or "follow". */
private const val BOILERPLATE_MAX_CHARS = 240

/**
 * A strong call to action at the start: "subscribe"/"sign up", or a verb
 * addressed to the reader ("Follow us", "Watch our"). A bare "Support grows
 * for ..." or "Watch the CEO on Spotify" is ordinary prose, not a CTA.
 */
private val BOILERPLATE_START = Regex(
    """(?is)^\s*(please\s+)?((subscribe|sign\s*up)\b|(follow|listen|watch|join|support)\s+(to\s+)?(us|our)\b)""",
)

/**
 * Distribution markers, not platform names: "Spotify" or "Twitter" can be the
 * topic of a real story, while a URL, handle, or a podcast/newsletter/channel
 * word marks the text as promotional.
 */
private val BOILERPLATE_CUE = Regex(
    """(?i)(https?://|www\.|@|\b(newsletter|podcast|rss|email|channel)\b)""",
)

/**
 * True when a short summary is only a subscribe/follow call to action. The
 * length and cue checks keep a real summary that happens to start with
 * "Follow" or "Watch"; only promotional text is dropped.
 */
internal fun isBoilerplateSummary(text: String): Boolean = text.length <= BOILERPLATE_MAX_CHARS &&
    BOILERPLATE_START.containsMatchIn(text) &&
    BOILERPLATE_CUE.containsMatchIn(text)

/**
 * One feed format. The defaults hold the item shape every format shares; a
 * parser supplies only the format-specific traversal.
 */
interface FeedParser {
    fun parse(doc: Document, fallbackPublished: Long): ParsedFeed

    /** One-paragraph plain-text summary, or null when empty or only boilerplate. */
    fun summaryOf(html: String?): String? {
        val text = stripHtml(html.orEmpty()).take(SUMMARY_CHARS)
        if (isBoilerplateSummary(text)) return null
        return text.ifEmpty { null }
    }

    /** Icon URL, kept only when it is a safe http(s) link. */
    fun iconOf(url: String?): String? = url?.takeIf { it.isNotBlank() }?.let(::safeHttpUrl)
}
