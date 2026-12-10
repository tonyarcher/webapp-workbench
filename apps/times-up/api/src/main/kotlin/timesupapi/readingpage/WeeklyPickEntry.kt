package timesupapi.readingpage

import timesupapi.platform.safeHttpUrl

/** One cited row on the weekly page: a highlight the reader made this week. */
data class WeeklyPickEntry(
    val articleTitle: String,
    val articleLink: String?,
    val quote: String,
    val note: String?,
    val highlightedAtEpochMs: Long,
)

/** Static weekly-picks page. Every dynamic string is escaped; links pass the
 *  same http(s) allow-list as feed URLs. No scripts, no external assets. */
internal fun weeklyPicksHtml(slug: String, windowLabel: String, entries: List<WeeklyPickEntry>): String {
    val body = StringBuilder()
    body.append(htmlHead(slug))
    body.append("<h1>Weekly picks</h1>\n")
    body.append("<p class=\"window\">").append(escapeHtml(windowLabel)).append("</p>\n")
    if (entries.isEmpty()) {
        body.append("<p>No highlights this week.</p>\n")
    }
    for (entry in entries) body.append(entryHtml(entry))
    body.append("</main></body></html>\n")
    return body.toString()
}

private fun htmlHead(slug: String): String {
    val out = StringBuilder()
    out.appendLine("""<!doctype html>""")
    out.appendLine("""<html lang=\"en\"><head><meta charset=\"utf-8\">""")
    out.appendLine("""<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">""")
    out.appendLine("""<title>Weekly picks — ${escapeHtml(slug)}</title>""")
    out.appendLine(
        """<style>body{font-family:Georgia,serif;max-width:42rem;margin:2rem auto;padding:0 1rem;line-height:1.55}""",
    )
    out.appendLine("""blockquote{margin:1rem 0;padding-left:1rem;border-left:3px solid #999}""")
    out.appendLine(""".window{color:#666}.note{color:#444}</style></head><body><main>""")
    return out.toString()
}

private fun entryHtml(entry: WeeklyPickEntry): String {
    val out = StringBuilder()
    out.append("<article>\n")
    val title = escapeHtml(entry.articleTitle)
    val href = entry.articleLink?.let { safeHttpUrl(it) }
    if (href != null) {
        out.append("<h2><a href=\"").append(escapeHtml(href)).append("\">").append(title).append("</a></h2>\n")
    } else {
        out.append("<h2>").append(title).append("</h2>\n")
    }
    out.append("<blockquote>").append(escapeHtml(entry.quote)).append("</blockquote>\n")
    if (!entry.note.isNullOrBlank()) {
        out.append("<p class=\"note\">").append(escapeHtml(entry.note)).append("</p>\n")
    }
    out.append("</article>\n")
    return out.toString()
}

internal fun escapeHtml(text: String): String = text
    .replace("&", "&amp;")
    .replace("<", "&lt;")
    .replace(">", "&gt;")
    .replace("\"", "&quot;")
    .replace("'", "&#39;")
