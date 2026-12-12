package timesupapi.reddit

import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.ObjectMapper
import org.springframework.http.HttpStatus
import org.springframework.stereotype.Service
import timesupapi.platform.ApiException
import timesupapi.platform.safeHttpUrl

private val mapper = ObjectMapper()
private const val MAX_ERROR_CHARS = 120

/** A resolved Reddit source for display and feed creation. */
data class RedditSource(val kind: String, val name: String, val title: String, val url: String, val iconUrl: String?)

/** Resolves subreddits/users through the public JSON API (app-only auth). */
@Service
class RedditResolver(private val client: RedditClient) {
    fun resolve(raw: String?): RedditSource {
        val target = parseRedditInput(raw)
        val aboutUrl = when (target) {
            is RedditTarget.Subreddit -> "https://www.reddit.com/r/${target.name}/about.json?raw_json=1"
            is RedditTarget.User -> "https://www.reddit.com/user/${target.name}/about.json?raw_json=1"
        }
        return parseAbout(target, get(aboutUrl))
    }

    private fun get(url: String): String = try {
        client.getJson(url)
    } catch (err: IllegalStateException) {
        throw mapped(err)
    } catch (err: IllegalArgumentException) {
        throw ApiException(HttpStatus.BAD_REQUEST, capped(err.message ?: "bad url"), err)
    }

    private fun mapped(err: IllegalStateException): ApiException = when {
        err.message == REDDIT_NOT_CONFIGURED ->
            ApiException(HttpStatus.SERVICE_UNAVAILABLE, REDDIT_NOT_CONFIGURED, err)

        err.message?.startsWith("HTTP 404") == true ->
            ApiException(HttpStatus.NOT_FOUND, "No such Reddit source", err)

        else -> ApiException(HttpStatus.BAD_GATEWAY, capped(err.message ?: "fetch failed"), err)
    }
}

/** Parses an about.json document for a subreddit or user target. */
internal fun parseAbout(target: RedditTarget, body: String): RedditSource {
    val root = parseObject(body)
    val data = root.path("data").takeIf { it.isObject } ?: root
    return when (target) {
        is RedditTarget.Subreddit -> subredditSource(target.name, data)
        is RedditTarget.User -> userSource(target.name, data)
    }
}

private fun subredditSource(name: String, data: JsonNode): RedditSource = RedditSource(
    kind = "subreddit",
    name = name,
    title = data.textOf("title")?.takeIf { it.isNotBlank() } ?: "r/$name",
    url = profileUrl(RedditTarget.Subreddit(name)),
    iconUrl = data.iconUrl(),
)

private fun userSource(name: String, data: JsonNode): RedditSource {
    val sub = data.path("subreddit")
    return RedditSource(
        kind = "user",
        name = name,
        title = sub.textOf("title")?.takeIf { it.isNotBlank() } ?: "u/$name",
        url = profileUrl(RedditTarget.User(name)),
        iconUrl = sub.iconUrl(),
    )
}

private fun JsonNode.iconUrl(): String? = textOf("icon_img")?.substringBefore('?')?.let { safeHttpUrl(it) }
    ?: textOf("community_icon")?.substringBefore('?')?.let { safeHttpUrl(it) }

private fun parseObject(body: String): JsonNode {
    val root = runCatching { mapper.readTree(body) }.getOrNull()
    if (root == null || !root.isObject) throw ApiException(HttpStatus.BAD_GATEWAY, "Reddit response is not JSON")
    return root
}

internal fun JsonNode.textOf(field: String): String? =
    path(field).takeIf { it.isTextual }?.asText()?.trim()?.takeIf { it.isNotEmpty() }

internal fun capped(message: String): String =
    if (message.length <= MAX_ERROR_CHARS) message else message.take(MAX_ERROR_CHARS)
