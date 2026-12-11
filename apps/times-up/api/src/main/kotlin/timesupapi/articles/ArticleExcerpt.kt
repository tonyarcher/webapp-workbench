package timesupapi.articles
import timesupapi.platform.stripHtml
private const val EXCERPT_MAX_CHARS = 4000
private const val SUMMARY_MAX_CHARS = 1000

/** Summaries are metadata for ranking/search, not content to retain: hard cap at ingest. */
fun summaryOf(raw: String?): String? {
    if (raw == null) return null
    return if (raw.length <= SUMMARY_MAX_CHARS) raw else raw.take(SUMMARY_MAX_CHARS)
}

/** Plain-text preview for list/search; capped so it stays cheap to select. */
fun excerptOf(html: String?): String {
    val text = stripHtml(html)
    return if (text.length <= EXCERPT_MAX_CHARS) text else text.take(EXCERPT_MAX_CHARS)
}
