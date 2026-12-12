package timesupapi.atprotocol

import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.ObjectMapper
import timesupapi.activitypub.itemsOf
import timesupapi.activitypub.textOf
import timesupapi.feeds.ParsedItem
import timesupapi.feeds.tryParsePub
import timesupapi.platform.safeHttpUrl

private val mapper = ObjectMapper()
private const val MAX_BSKY_ITEMS = 50
private const val TITLE_CHARS = 100
private const val EXCERPT_CHARS = 500
private const val CONTENT_CHARS = 20_000
private const val AT_PREFIX = "at://"

/**
 * Normalizes a getAuthorFeed page into feed items. Reposts carry the original
 * post, so guid = post URI dedupes a repost against the original (saveItem
 * keys on feed + guid). Quotes append their text to the summary.
 */
internal fun normalizeAuthorFeed(pageText: String, nowMs: Long): List<ParsedItem> {
    val root = runCatching { mapper.readTree(pageText) }.getOrNull() ?: return emptyList()
    if (!root.isObject) return emptyList()
    return root.itemsOf("feed")
        .mapNotNull { entry -> entry.path("post").takeIf { it.isObject }?.let { toItem(it, entry, nowMs) } }
        .sortedByDescending { it.published }
        .take(MAX_BSKY_ITEMS)
}

private fun toItem(post: JsonNode, entry: JsonNode, nowMs: Long): ParsedItem? {
    val uri = post.textOf("uri")?.takeIf { it.startsWith(AT_PREFIX) } ?: return null
    val record = post.path("record").takeIf { it.isObject } ?: return null
    val recordType = record.textOf("\$type")
    if (recordType != null && recordType != "app.bsky.feed.post") return null
    val author = post.path("author")
    val handle = author.textOf("handle") ?: return null
    val text = record.textOf("text").orEmpty()
    val media = postMedia(post, record)
    if (text.isBlank() && media == null) return null
    val plain = text.trim()
    return ParsedItem(
        guid = uri,
        title = plain.take(TITLE_CHARS).ifEmpty { null } ?: "Post by @$handle",
        published = publishedOf(record, entry, nowMs),
        link = postLink(handle, uri),
        author = "@$handle",
        summary = summaryOf(plain, quoteText(post, record)),
        content = htmlOf(plain),
        media = media,
    )
}

private fun publishedOf(record: JsonNode, entry: JsonNode, nowMs: Long): Long {
    val created = tryParsePub(record.textOf("createdAt"), 0L)
    if (created > 0L) return created
    val indexed = tryParsePub(entry.path("post").textOf("indexedAt"), 0L)
    return if (indexed > 0L) indexed else nowMs
}

private fun postLink(handle: String, uri: String): String =
    "https://bsky.app/profile/$handle/post/${uri.substringAfterLast('/')}"

private fun summaryOf(text: String, quote: String?): String? {
    val excerpt = text.take(EXCERPT_CHARS)
    val quoted = quote?.let { " Quoting: ${it.take(EXCERPT_CHARS)}" }.orEmpty()
    return (excerpt + quoted).trim().ifEmpty { null }
}

/** Plain post text becomes simple paragraphs; the save pipeline sanitizes again. */
private fun htmlOf(text: String): String? {
    if (text.isBlank()) return null
    val escaped = text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
    val body = escaped.split("\n\n").joinToString("") { "<p>${it.replace("\n", "<br>")}</p>" }
    return body.take(CONTENT_CHARS)
}
