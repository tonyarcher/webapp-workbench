package timesupapi.reddit

import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.ObjectMapper
import timesupapi.feeds.ParsedItem
import timesupapi.platform.safeHttpUrl

private val mapper = ObjectMapper()
private const val MAX_REDDIT_ITEMS = 50
private const val TITLE_CHARS = 200
private const val MILLIS_PER_SECOND = 1000L
private const val CANONICAL_BASE = "https://www.reddit.com"

/**
 * Normalizes a hot listing page into feed items. Score, comment count, and
 * flair ride in the summary signals; thumbnails map to media when real URLs.
 */
internal fun normalizeListing(pageText: String, nowMs: Long): List<ParsedItem> {
    val root = runCatching { mapper.readTree(pageText) }.getOrNull() ?: return emptyList()
    if (!root.isObject) return emptyList()
    return root.path("data").itemsOf("children")
        .mapNotNull { it.path("data").takeIf { d -> d.isObject }?.let { d -> toItem(d, nowMs) } }
        .sortedByDescending { it.published }
        .take(MAX_REDDIT_ITEMS)
}

private fun toItem(data: JsonNode, nowMs: Long): ParsedItem? {
    val title = data.textOf("title")?.takeIf { it.isNotBlank() } ?: return null
    val permalink = data.textOf("permalink")?.takeIf { it.startsWith("/") } ?: return null
    val id = data.textOf("name") ?: data.textOf("id") ?: return null
    val plain = plainText(data)
    return ParsedItem(
        guid = id,
        title = title.take(TITLE_CHARS),
        published = publishedOf(data, nowMs),
        link = safeHttpUrl(CANONICAL_BASE + permalink),
        author = data.textOf("author")?.let { "u/$it" },
        summary = summaryOf(data, plain),
        content = htmlOf(data, plain),
        media = mediaOf(data),
    )
}

private fun publishedOf(data: JsonNode, nowMs: Long): Long {
    val created = data.path("created_utc").takeIf { it.isNumber }?.asDouble()
    return if (created != null && created > 0) (created * MILLIS_PER_SECOND).toLong() else nowMs
}

private fun mediaOf(data: JsonNode): String? {
    data.textOf("thumbnail")?.let { safeHttpUrl(it) }?.let { return it }
    val preview = data.path("preview").path("images").firstOrNull()?.path("source")
    return preview?.textOf("url")?.let { safeHttpUrl(it.replace("&amp;", "&")) }
}

private fun JsonNode.itemsOf(field: String): List<JsonNode> = path(field).takeIf { it.isArray }?.toList().orEmpty()
