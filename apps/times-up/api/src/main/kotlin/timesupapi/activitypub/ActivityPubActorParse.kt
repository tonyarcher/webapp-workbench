package timesupapi.activitypub

import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.ObjectMapper
import org.springframework.http.HttpStatus
import timesupapi.platform.ApiException
import timesupapi.platform.safeHttpUrl

private val mapper = ObjectMapper()

private fun actorRoot(body: String): JsonNode {
    val root = runCatching { mapper.readTree(body) }.getOrNull()
    if (root == null || !root.isObject) throw ApiException(HttpStatus.BAD_GATEWAY, "Actor document is not JSON")
    return root
}

private fun actorIdOf(root: JsonNode): String =
    root.textOf("id") ?: throw ApiException(HttpStatus.BAD_GATEWAY, "Actor document has no id")

/** Parses an actor document; the id must match the requested URL. */
internal fun parseActor(requested: String, finalUrl: String, body: String): ActorDoc {
    val root = actorRoot(body)
    val id = actorIdOf(root)
    if (!sameActor(id, requested) && !sameActor(id, finalUrl)) {
        throw ApiException(HttpStatus.BAD_REQUEST, "Actor id mismatch")
    }
    val host = runCatching { java.net.URI(id).host?.lowercase() }.getOrNull().orEmpty()
    val user = root.textOf("preferredUsername") ?: "user"
    val handle = ApHandle(user, host)
    val name = root.textOf("name")
    val outbox = root.textOf("outbox")?.let { safeHttpUrl(it) }
        ?: throw ApiException(HttpStatus.BAD_GATEWAY, "Actor document has no outbox")
    return ActorDoc(
        actorId = id,
        handle = canonicalHandle(handle),
        displayName = displayTitle(name, canonicalHandle(handle)),
        profileUrl = root.linkUrl("url") ?: id,
        outboxUrl = outbox,
        iconUrl = root.iconHref(),
    )
}

/** Document id must equal the requested URL, modulo a trailing slash. Strict, documented. */
internal fun sameActor(documentId: String, requested: String): Boolean =
    documentId == requested || documentId.trimEnd('/') == requested.trimEnd('/')

internal fun displayTitle(name: String?, handle: String): String {
    val clean = name?.trim().orEmpty()
    if (clean.isEmpty()) return handle
    return "$clean ($handle)"
}

private fun JsonNode.linkUrl(field: String): String? {
    val node = path(field)
    return when {
        node.isTextual -> node.asText()?.let { safeHttpUrl(it) }
        node.isObject -> node.textOf("href")?.let { safeHttpUrl(it) }
        node.isArray -> node.firstNotNullOfOrNull { entry -> entryHref(entry) }
        else -> null
    }
}

private fun entryHref(entry: JsonNode): String? = if (entry.isTextual) {
    safeHttpUrl(entry.asText())
} else {
    entry.textOf("href")?.let { safeHttpUrl(it) }
}

private fun JsonNode.iconHref(): String? {
    val icon = path("icon")
    val fromIcon = if (icon.isObject) icon.textOf("url")?.let { safeHttpUrl(it) } else null
    return fromIcon ?: path("image").takeIf { it.isObject }?.textOf("url")?.let { safeHttpUrl(it) }
}
