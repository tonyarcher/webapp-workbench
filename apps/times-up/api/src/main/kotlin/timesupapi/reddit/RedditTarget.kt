package timesupapi.reddit

import org.springframework.http.HttpStatus
import timesupapi.platform.ApiException

/** A parsed Reddit target: a subreddit or a user, by name. */
internal sealed interface RedditTarget {
    val name: String
    data class Subreddit(override val name: String) : RedditTarget
    data class User(override val name: String) : RedditTarget
}

private const val MIN_NAME_CHARS = 2
private const val MAX_SUBREDDIT_CHARS = 21
private const val MAX_USER_CHARS = 20
private val SUBREDDIT_RE = Regex("^[A-Za-z0-9_]{3,21}$")
private val USER_RE = Regex("^[A-Za-z0-9_-]{3,20}$")

/** Parses r/name, u/name, bare names, and reddit.com profile/subreddit URLs. */
internal fun parseRedditInput(raw: String?): RedditTarget {
    val input = raw?.trim().orEmpty()
    if (input.isEmpty()) throw ApiException(HttpStatus.BAD_REQUEST, "Enter a subreddit like r/programming")
    if (input.startsWith("http://", ignoreCase = true) || input.startsWith("https://", ignoreCase = true)) {
        return targetFromUrl(input)
    }
    return when {
        input.startsWith("r/") -> RedditTarget.Subreddit(validateSubreddit(input.removePrefix("r/")))
        input.startsWith("u/") -> RedditTarget.User(validateUser(input.removePrefix("u/")))
        input.startsWith("/r/") -> RedditTarget.Subreddit(validateSubreddit(input.removePrefix("/r/")))
        input.startsWith("/u/") -> RedditTarget.User(validateUser(input.removePrefix("/u/")))
        else -> RedditTarget.Subreddit(validateSubreddit(input))
    }
}

private fun badUrl(message: String): Nothing = throw ApiException(HttpStatus.BAD_REQUEST, message)

private fun targetFromUrl(url: String): RedditTarget {
    val uri = runCatching { java.net.URI(url) }.getOrNull() ?: badUrl("Invalid Reddit URL")
    val host = uri.host?.lowercase().orEmpty()
    if (host != "reddit.com" && !host.endsWith(".reddit.com")) badUrl("Not a Reddit URL")
    val segments = uri.path.orEmpty().split('/').filter { it.isNotEmpty() }
    return when (segments.firstOrNull()) {
        "r" -> RedditTarget.Subreddit(validateSubreddit(segments.getOrNull(1).orEmpty()))
        "user", "u" -> RedditTarget.User(validateUser(segments.getOrNull(1).orEmpty()))
        else -> badUrl("Not a Reddit subreddit or user URL")
    }
}

private fun validateSubreddit(raw: String): String {
    val name = raw.trim().trimEnd('/')
    if (!SUBREDDIT_RE.matches(name)) throw ApiException(HttpStatus.BAD_REQUEST, "Invalid subreddit name")
    return name
}

private fun validateUser(raw: String): String {
    val name = raw.trim().trimEnd('/')
    if (!USER_RE.matches(name)) throw ApiException(HttpStatus.BAD_REQUEST, "Invalid Reddit username")
    return name
}

/** Canonical listing URL stored on the feed row (the ingest endpoint). */
internal fun listingUrl(target: RedditTarget): String = when (target) {
    is RedditTarget.Subreddit -> "https://www.reddit.com/r/${target.name}/hot.json?raw_json=1"
    is RedditTarget.User -> "https://www.reddit.com/user/${target.name}/hot.json?raw_json=1"
}

/** Human URL for display and provenance. */
internal fun profileUrl(target: RedditTarget): String = when (target) {
    is RedditTarget.Subreddit -> "https://www.reddit.com/r/${target.name}/"
    is RedditTarget.User -> "https://www.reddit.com/user/${target.name}/"
}

internal fun kindOf(target: RedditTarget): String = when (target) {
    is RedditTarget.Subreddit -> "subreddit"
    is RedditTarget.User -> "user"
}
