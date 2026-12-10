package timesupapi.activitypub

import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.ObjectMapper
import org.springframework.http.HttpStatus
import org.springframework.stereotype.Service
import timesupapi.platform.ApiException
import timesupapi.platform.safeHttpUrl

private val mapper = ObjectMapper()
private const val MAX_ERROR_CHARS = 120
private const val NOT_MODIFIED = 304

/** An ActivityPub actor as Times Up needs it: identity, outbox, and display. */
data class ActorDoc(
    val actorId: String,
    val handle: String,
    val displayName: String,
    val profileUrl: String,
    val outboxUrl: String,
    val iconUrl: String?,
)

/** Resolves handles and actor URLs into actor documents. Throws ApiException on failure. */
@Service
class ActivityPubResolver(private val fetcher: ActivityPubFetcher) {
    fun resolve(raw: String?): ActorDoc = when (val target = parseApInput(raw)) {
        is ApTarget.Nick -> fetchActor(webfingerActor(target.handle))
        is ApTarget.Actor -> fetchActor(target.url)
    }

    fun fetchActor(actorId: String): ActorDoc {
        val result = get(actorId)
        if (result.status == NOT_MODIFIED || result.bodyText == null) {
            throw ApiException(HttpStatus.BAD_GATEWAY, "Actor fetch returned no document")
        }
        return parseActor(actorId, result.finalUrl ?: actorId, result.bodyText)
    }

    private fun webfingerActor(handle: ApHandle): String {
        val result = get(webfingerUrl(handle))
        if (result.bodyText == null) throw ApiException(HttpStatus.NOT_FOUND, "No such account")
        return webfingerLink(result.bodyText, handle)
    }

    private fun get(url: String): FetchedJson = try {
        fetcher.getJson(url)
    } catch (err: IllegalStateException) {
        throw ApiException(HttpStatus.NOT_FOUND, capped(err.message ?: "fetch failed"), err)
    } catch (err: IllegalArgumentException) {
        throw ApiException(HttpStatus.BAD_REQUEST, capped(err.message ?: "bad url"), err)
    }
}

/** Picks the ActivityStreams actor link out of a WebFinger response. */
internal fun webfingerLink(body: String, handle: ApHandle): String {
    val links = webfingerLinks(body)
    return links.firstNotNullOfOrNull { selfActorHref(it) }
        ?: throw ApiException(HttpStatus.NOT_FOUND, "No such account on ${handle.instance}")
}

private fun webfingerLinks(body: String): List<JsonNode> {
    val root = runCatching { mapper.readTree(body) }.getOrNull()
        ?: throw ApiException(HttpStatus.NOT_FOUND, "No such account")
    return root.path("links").takeIf { it.isArray }?.toList().orEmpty()
}

private fun selfActorHref(link: JsonNode): String? {
    if (!link.isObject || link.textOf("rel") != "self") return null
    if (!link.textOf("type").orEmpty().contains("activity+json")) return null
    return link.textOf("href")?.let { safeHttpUrl(it) }?.let { actorUrl(it) }
}

internal fun capped(message: String): String =
    if (message.length <= MAX_ERROR_CHARS) message else message.take(MAX_ERROR_CHARS)
