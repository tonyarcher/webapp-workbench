package timesupapi.reddit

import com.fasterxml.jackson.databind.JsonNode
import org.jsoup.Jsoup

private const val EXCERPT_CHARS = 500
private const val CONTENT_CHARS = 20_000

internal fun summaryOf(data: JsonNode, plain: String): String? {
    val signals = signalsOf(data)
    val excerpt = plain.take(EXCERPT_CHARS)
    val text = if (signals.isEmpty()) excerpt else "$signals $excerpt"
    return text.trim().ifEmpty { null }
}

private fun signalsOf(data: JsonNode): String {
    val flair = data.textOf("link_flair_text")
    val score = data.path("score").takeIf { it.isNumber }?.asInt()
    val comments = data.path("num_comments").takeIf { it.isNumber }?.asInt()
    val parts = listOfNotNull(
        flair?.let { "[$it]" },
        score?.let { "$it pts" },
        comments?.let { "$it comments" },
    )
    return if (parts.isEmpty()) "" else parts.joinToString(" · ")
}

internal fun plainText(data: JsonNode): String {
    val self = data.textOf("selftext").orEmpty()
    if (self.isNotBlank()) return self
    val html = data.textOf("selftext_html") ?: return ""
    return Jsoup.parseBodyFragment(html).body().text().trim()
}

internal fun htmlOf(data: JsonNode, plain: String): String? {
    val html = data.textOf("selftext_html")?.let { unescapeEntities(it) }
    val decoded = html?.let { Jsoup.parseBodyFragment(it).body().html() }
    val body = decoded?.takeIf { it.isNotBlank() }
        ?: plain.takeIf { it.isNotBlank() }?.let { textToHtml(it) }
    return body?.take(CONTENT_CHARS)
}

/** Reddit selftext_html arrives entity-escaped; decode once before parsing. */
private fun unescapeEntities(text: String): String = text
    .replace("&lt;", "<")
    .replace("&gt;", ">")
    .replace("&quot;", "\"")
    .replace("&#39;", "'")
    .replace("&amp;", "&")

private fun textToHtml(text: String): String {
    val escaped = text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
    return escaped.split("\n\n").joinToString("") { "<p>${it.replace("\n", "<br>")}</p>" }
}
