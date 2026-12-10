package timesupapi.atprotocol

import com.fasterxml.jackson.databind.JsonNode
import timesupapi.activitypub.itemsOf
import timesupapi.activitypub.textOf
import timesupapi.platform.safeHttpUrl

/** Embed/media extraction for AT Protocol posts: images, video, external, quotes. */
internal fun postMedia(post: JsonNode, record: JsonNode): String? =
    embedMedia(post.path("embed")) ?: embedMedia(record.path("embed"))

internal fun embedMedia(embed: JsonNode): String? = when (embed.textOf("\$type")) {
    "app.bsky.embed.images#view" -> firstImage(embed)

    "app.bsky.embed.video#view" -> embed.textOf("playlist")?.let { safeHttpUrl(it) }
        ?: embed.textOf("thumbnail")?.let { safeHttpUrl(it) }

    "app.bsky.embed.external#view" -> embed.path("external").thumbUrl()

    "app.bsky.embed.recordWithMedia#view" -> embedMedia(embed.path("media"))

    else -> embeddedMediaFallback(embed)
}

private fun embeddedMediaFallback(embed: JsonNode): String? {
    firstImageOrNull(embed)?.let { return it }
    embed.textOf("playlist")?.let { safeHttpUrl(it) }?.let { return it }
    return embed.path("external").thumbUrl()
}

private fun firstImageOrNull(embed: JsonNode): String? {
    val images = embed.itemsOf("images")
    if (images.isEmpty()) return null
    return firstImage(embed)
}

private fun firstImage(embed: JsonNode): String? = embed.itemsOf("images")
    .firstNotNullOfOrNull { it.path("fullsize").textOfValue() ?: it.path("thumb").textOfValue() }

private fun JsonNode.thumbUrl(): String? {
    if (!isObject) return null
    return textOf("thumb")?.let { safeHttpUrl(it) }
}

private fun JsonNode.textOfValue(): String? = takeIf { it.isTextual }?.asText()?.let { safeHttpUrl(it) }

internal fun quoteText(post: JsonNode, record: JsonNode): String? =
    embedQuote(post.path("embed")) ?: embedQuote(record.path("embed"))

private fun embedQuote(embed: JsonNode): String? {
    if (embed.textOf("\$type") == "app.bsky.embed.recordWithMedia#view") return embedQuote(embed.path("record"))
    if (embed.textOf("\$type") != "app.bsky.embed.record#view") return null
    val quoted = embed.path("record")
    val authorHandle = quoted.path("author").textOf("handle") ?: return null
    val text = quoted.path("value").textOf("text") ?: return null
    return "@$authorHandle: $text"
}
