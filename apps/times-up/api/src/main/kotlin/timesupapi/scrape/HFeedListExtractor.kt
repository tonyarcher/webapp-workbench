package timesupapi.scrape

import org.jsoup.nodes.Document
import org.jsoup.nodes.Element
import org.springframework.stereotype.Component
import timesupapi.feeds.tryParsePub
import timesupapi.platform.safeHttpUrl

private const val MAX_SUMMARY_H = 300
private const val MAX_TITLE_H = 200
private const val MULTI_CONFIDENCE = 0.85f
private const val SINGLE_CONFIDENCE = 0.6f

/** Microformats2 h-feed pages: explicit h-entry markup is the strongest
 *  standards-based list signal, so it outranks the heuristic extractors. */
@Component
class HFeedListExtractor : PageExtractor {
    override val id = "h-feed"
    override val label = "Microformats feed"

    override fun confidence(doc: Document): Float = when (extract(doc, doc.baseUri()).size) {
        in 2..Int.MAX_VALUE -> MULTI_CONFIDENCE
        1 -> SINGLE_CONFIDENCE
        else -> 0f
    }

    override fun extract(doc: Document, baseUrl: String): List<ScrapeCandidate> = entries(doc).mapNotNull(::candidateOf)

    private fun entries(doc: Document): List<Element> = doc.select(".h-feed .h-entry")

    private fun candidateOf(entry: Element): ScrapeCandidate? {
        val link = linkOf(entry) ?: return null
        val rawHref = link.absUrl("href").ifBlank { link.attr("href") }
        val url = safeHttpUrl(rawHref) ?: return null
        val title = titleOf(entry, link) ?: return null
        return ScrapeCandidate(
            title = title,
            url = url,
            published = publishedOf(entry),
            summary = entry.selectFirst(".p-summary")?.text()?.trim()?.take(MAX_SUMMARY_H)?.ifEmpty { null },
            elementSelector = cssPath(entry),
        )
    }

    private fun linkOf(entry: Element): Element? = entry.selectFirst("a.u-url[href], .u-url[href]")
        ?: entry.selectFirst("h1 a[href], h2 a[href], h3 a[href], a[href]")

    private fun titleOf(entry: Element, link: Element): String? {
        val named = entry.selectFirst(".p-name")?.text()?.trim()?.ifEmpty { null }
        if (named != null) return named.take(MAX_TITLE_H)
        val fromLink = link.text().trim().ifEmpty { null }
        if (fromLink != null) return fromLink.take(MAX_TITLE_H)
        return entry.selectFirst("h1, h2, h3")?.text()?.trim()?.take(MAX_TITLE_H)?.ifEmpty { null }
    }

    private fun publishedOf(entry: Element): Long? {
        val el = entry.selectFirst(".dt-published") ?: entry.selectFirst("time[datetime]") ?: return null
        val value = el.attr("datetime").ifBlank { el.text() }
        return tryParsePub(value, 0L).takeIf { it > 0 }
    }
}
