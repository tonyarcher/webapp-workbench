package timesupapi.activitypub

import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.ObjectMapper
import timesupapi.platform.safeHttpUrl

private val mapper = ObjectMapper()

internal const val MAX_NOTE_FETCHES = 20

internal fun JsonNode.textOf(field: String): String? =
    path(field).takeIf { it.isTextual }?.asText()?.trim()?.takeIf { it.isNotEmpty() }

internal fun JsonNode.itemsOf(field: String): List<JsonNode> = path(field).takeIf { it.isArray }?.toList().orEmpty()

/**
 * Returns the one-hop page URL when the collection only links its first
 * page, or null when items are inline (or there is nothing to follow).
 */
internal fun outboxFirstPageUrl(collectionText: String): String? {
    val root = runCatching { mapper.readTree(collectionText) }.getOrNull() ?: return null
    if (!root.isObject) return null
    if (root.itemsOf("orderedItems").isNotEmpty() || root.itemsOf("items").isNotEmpty()) return null
    return root.textOf("first")?.let { safeHttpUrl(it) }
}

internal fun pageActivities(root: JsonNode): List<JsonNode> {
    val inline = root.itemsOf("orderedItems").ifEmpty { root.itemsOf("items") }
    if (inline.isNotEmpty()) return inline
    if (root.isObject && (root.textOf("type") == "Create" || root.textOf("type") == "Announce")) {
        return listOf(root)
    }
    return emptyList()
}

internal fun capped(fetchNote: (String) -> String?): (String) -> String? {
    var calls = 0
    return { url ->
        calls++
        if (calls > MAX_NOTE_FETCHES) null else fetchNote(url)
    }
}
