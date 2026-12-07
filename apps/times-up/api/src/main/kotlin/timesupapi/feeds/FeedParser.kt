package timesupapi.feeds
import org.w3c.dom.Document
import timesupapi.platform.safeHttpUrl
import timesupapi.platform.stripHtml

/** Stored summaries are truncated to one short paragraph. */
private const val SUMMARY_CHARS = 500

/**
 * One feed format. The defaults hold the item shape every format shares; a
 * parser supplies only the format-specific traversal.
 */
interface FeedParser {
    fun parse(doc: Document, fallbackPublished: Long): ParsedFeed

    /** One-paragraph plain-text summary, or null when empty. */
    fun summaryOf(html: String?): String? = stripHtml(html.orEmpty()).take(SUMMARY_CHARS).ifEmpty { null }

    /** Icon URL, kept only when it is a safe http(s) link. */
    fun iconOf(url: String?): String? = url?.takeIf { it.isNotBlank() }?.let(::safeHttpUrl)
}
