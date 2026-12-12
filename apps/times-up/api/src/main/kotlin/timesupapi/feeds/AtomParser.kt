package timesupapi.feeds
import org.w3c.dom.Document
import org.w3c.dom.Element
import timesupapi.articles.parseCommentCount
import timesupapi.platform.safeHttpUrl

internal object AtomParser : FeedParser {
    override fun parse(doc: Document, fallbackPublished: Long): ParsedFeed {
        val feedEl = doc.documentElement
        val title = feedEl.childText("title").ifEmpty { "Untitled feed" }
        val items = feedEl.descendants("entry").map { entry(it, fallbackPublished, title) }
        return ParsedFeed(
            title,
            siteUrl(feedEl),
            items,
            iconOf(
                feedEl.childText("logo").ifEmpty {
                    feedEl.childText("icon")
                },
            ),
            hubUrl = feedLink(feedEl, "hub"),
            selfUrl = feedLink(feedEl, "self"),
        )
    }

    private fun feedLink(feedEl: Element, rel: String): String? {
        for (link in feedEl.descendants("link")) {
            if (link.getAttribute("rel") != rel) continue
            val href = safeHttpUrl(link.getAttribute("href"))
            if (href != null) return href
        }
        return null
    }

    private fun siteUrl(feedEl: Element): String? {
        var siteUrl: String? = null
        for (link in feedEl.descendants("link")) {
            val href = safeHttpUrl(link.getAttribute("href")) ?: continue
            if (siteUrl == null || link.getAttribute("rel") == "alternate") siteUrl = href
        }
        return siteUrl
    }

    private fun entry(entry: Element, fallbackPublished: Long, feedTitle: String): ParsedItem {
        val link = link(entry)
        val published = published(entry, fallbackPublished)
        val summary = entry.childText("summary")
        val content = entry.childText("content")
        // YouTube-style entries carry description/thumbnail under media:group
        // instead of summary/content; fall back only when those are blank.
        val description = entry.firstDesc("description")?.textContent?.trim().orEmpty()
        val fallbackBody = content.ifEmpty { summary }.ifEmpty { description }
        return ParsedItem(
            guid = entry.childText("id").ifEmpty { link }.orEmpty().ifEmpty { "$published-$feedTitle" },
            title = entry.childText("title").ifEmpty { "(untitled)" },
            published = published,
            link = link,
            author = entry.childText("name").ifEmpty { null },
            summary = summaryOf(summary.ifEmpty { description }),
            content = fallbackBody.ifEmpty { null },
            media = parseAtomMedia(entry) ?: firstImageUrl(fallbackBody.ifEmpty { null }, link),
            comments = parseCommentCount(entry),
        )
    }

    private fun link(entry: Element): String? {
        var link: String? = null
        for (l in entry.descendants("link")) {
            val href = safeHttpUrl(l.getAttribute("href")) ?: continue
            if (link == null || l.getAttribute("rel") == "alternate") link = href
        }
        return link
    }

    private fun published(entry: Element, fallbackPublished: Long): Long {
        val pub = tryParsePub(entry.childText("published").ifEmpty { null }, 0L)
        if (pub != 0L) return pub
        val upd = tryParsePub(entry.childText("updated").ifEmpty { null }, 0L)
        return if (upd != 0L) upd else fallbackPublished
    }
}
