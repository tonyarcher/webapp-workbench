package timesupapi.atprotocol

import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.ObjectMapper
import org.springframework.http.HttpStatus
import org.springframework.stereotype.Service
import timesupapi.platform.ApiException
import timesupapi.platform.safeHttpUrl
import java.net.URLEncoder
import java.nio.charset.StandardCharsets

private val mapper = ObjectMapper()
private const val MAX_ERROR_CHARS = 120
private const val PUBLIC_API = "https://public.api.bsky.app"

/** A Bluesky actor as Times Up needs it: identity, handle, and display. */
data class AtprotocolActor(
    val did: String,
    val handle: String,
    val displayName: String,
    val profileUrl: String,
    val avatarUrl: String?,
)

/** Resolves handles/DIDs through the public AT Protocol API. Throws ApiException on failure. */
@Service
class AtprotocolResolver(private val fetcher: AtprotocolFetcher) {
    fun resolve(raw: String?): AtprotocolActor = when (val target = parseAtprotocolInput(raw)) {
        is AtprotocolTarget.Handle -> fetchProfile(resolveHandle(target.name))
        is AtprotocolTarget.Did -> fetchProfile(target.did)
    }

    fun fetchProfile(did: String): AtprotocolActor {
        val body = get("$PUBLIC_API/xrpc/app.bsky.actor.getProfile?actor=${enc(did)}")
        return parseProfile(did, body)
    }

    private fun resolveHandle(handle: String): String {
        val body = get("$PUBLIC_API/xrpc/com.atproto.identity.resolveHandle?handle=${enc(handle)}")
        val root = parseObject(body, HttpStatus.NOT_FOUND, "No such account")
        val did = root.textOf("did") ?: throw ApiException(HttpStatus.NOT_FOUND, "No such account")
        return validateDid(did)
    }

    private fun get(url: String): String = try {
        fetcher.getJson(url)
    } catch (err: IllegalStateException) {
        throw ApiException(HttpStatus.NOT_FOUND, capped(err.message ?: "fetch failed"), err)
    } catch (err: IllegalArgumentException) {
        throw ApiException(HttpStatus.BAD_REQUEST, capped(err.message ?: "bad url"), err)
    }
}

/** Parses a getProfile document; the returned DID must match the requested one. */
internal fun parseProfile(requestedDid: String, body: String): AtprotocolActor {
    val root = parseObject(body, HttpStatus.BAD_GATEWAY, "Profile document is not JSON")
    val did = root.textOf("did") ?: throw ApiException(HttpStatus.BAD_GATEWAY, "Profile document has no did")
    if (did != requestedDid) throw ApiException(HttpStatus.BAD_REQUEST, "Profile did mismatch")
    val handle = root.textOf("handle")?.let { validateHandle(it) } ?: requestedDid
    val name = root.textOf("displayName")
    return AtprotocolActor(
        did = did,
        handle = handle,
        displayName = displayTitle(name, handle),
        profileUrl = "https://bsky.app/profile/$handle",
        avatarUrl = root.textOf("avatar")?.let { safeHttpUrl(it) },
    )
}

internal fun displayTitle(name: String?, handle: String): String {
    val clean = name?.trim().orEmpty()
    if (clean.isEmpty()) return handle
    return "$clean (@$handle)"
}

private fun parseObject(body: String, status: HttpStatus, message: String): JsonNode {
    val root = runCatching { mapper.readTree(body) }.getOrNull()
    if (root == null || !root.isObject) throw ApiException(status, message)
    return root
}

private fun JsonNode.textOf(field: String): String? =
    path(field).takeIf { it.isTextual }?.asText()?.trim()?.takeIf { it.isNotEmpty() }

private fun enc(value: String): String = URLEncoder.encode(value, StandardCharsets.UTF_8)

internal fun capped(message: String): String =
    if (message.length <= MAX_ERROR_CHARS) message else message.take(MAX_ERROR_CHARS)
