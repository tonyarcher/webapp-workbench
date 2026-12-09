package timesupapi.activitypub

import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.ObjectMapper
import timesupapi.feeds.ParsedItem
import timesupapi.feeds.tryParsePub
import timesupapi.platform.safeHttpUrl
import timesupapi.platform.stripHtml

private val mapper = ObjectMapper()
private const val MAX_AP_ITEMS = 50
private const val TITLE_CHARS = 100
private const val EXCERPT_CHARS = 500
private val postTypes = setOf("Note", "Article", "Video")

/**
 * Normalizes an outbox page into feed items. String object references are
 * resolved through [fetchNote] (note JSON text, or null), capped at
 * [MAX_NOTE_FETCHES] resolutions per outbox. Public outboxes hold only
 * public posts, so every resolvable post-like object becomes an article.
 */
internal fun normalizeOutbox(
    pageText: String,
    fetchNote: (String) -> String?,
    handle: String,
    nowMs: Long,
): List<ParsedItem> {
    val root = runCatching { mapper.readTree(pageText) }.getOrNull() ?: return emptyList()
    val activities = pageActivities(root)
    val cappedFetch = capped(fetchNote)
    return activities.mapNotNull { toNote(it, cappedFetch) }
        .mapNotNull { toItem(it, handle, nowMs) }
        .sortedByDescending { it.published }
        .take(MAX_AP_ITEMS)
}

/** Resolves a Create/Announce activity to its post-like object, if any. */
private fun toNote(activity: JsonNode, fetchNote: (String) -> String?): JsonNode? {
    if (!activity.isObject) return null
    val type = activity.textOf("type") ?: return null
    if (type != "Create" && type != "Announce") return null
    val node = resolveObject(activity.path("object"), fetchNote) ?: return null
    return node.takeIf { it.isObject && it.textOf("type") in postTypes }
}

private fun resolveObject(obj: JsonNode, fetchNote: (String) -> String?): JsonNode? = when {
    obj.isObject -> obj
    obj.isTextual -> obj.asText()?.let { fetchNote(it) }?.let { runCatching { mapper.readTree(it) }.getOrNull() }
    else -> null
}

private fun toItem(note: JsonNode, handle: String, nowMs: Long): ParsedItem? {
    val id = note.textOf("id")?.let { safeHttpUrl(it) } ?: return null
    val media = noteMedia(note)
    val html = note.textOf("content") ?: note.textOf("summary")
    if (html.isNullOrBlank() && media == null) return null
    val warning = note.textOf("summary")?.takeIf { note.textOf("content") != null }
    val plain = stripHtml(html)
    val link = note.textOf("url")?.let { safeHttpUrl(it) } ?: id
    return ParsedItem(
        guid = id,
        title = warning?.ifBlank { null } ?: plain.take(TITLE_CHARS).ifEmpty { null } ?: "Post by $handle",
        published = tryParsePub(note.textOf("published"), nowMs),
        link = link,
        author = handle,
        summary = apSummary(warning, plain),
        content = html?.ifBlank { null },
        media = media,
    )
}

private fun apSummary(warning: String?, plain: String): String? {
    val excerpt = plain.take(EXCERPT_CHARS)
    val text = if (warning.isNullOrBlank()) excerpt else "CW: $warning $excerpt"
    return text.trim().ifEmpty { null }
}

private fun noteMedia(note: JsonNode): String? = note.itemsOf("attachment")
    .filter { it.isObject }
    .filter { isMediaAttachment(it) }
    .firstNotNullOfOrNull { it.textOf("url")?.let { safeHttpUrl(it) } }

private fun isMediaAttachment(attachment: JsonNode): Boolean {
    val mediaType = attachment.textOf("mediaType").orEmpty()
    return mediaType.startsWith("image/") || mediaType.startsWith("video/")
}
