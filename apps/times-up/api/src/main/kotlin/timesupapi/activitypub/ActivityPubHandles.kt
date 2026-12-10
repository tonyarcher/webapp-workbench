package timesupapi.activitypub

import org.springframework.http.HttpStatus
import timesupapi.platform.ApiException
import timesupapi.platform.safeHttpUrl
import java.net.URI

/** A parsed Mastodon-style handle: user plus lowercase instance host. */
internal data class ApHandle(val user: String, val instance: String)

/** Either a handle that needs WebFinger, or an actor URL to fetch directly. */
internal sealed interface ApTarget {
    data class Nick(val handle: ApHandle) : ApTarget
    data class Actor(val url: String) : ApTarget
}

/** Parses handle forms, or an https actor URL. Anything else is a 400. */
internal fun parseApInput(raw: String?): ApTarget {
    val input = raw?.trim().orEmpty()
    if (input.isEmpty()) throw ApiException(HttpStatus.BAD_REQUEST, "Enter a handle like @user@instance")
    if (input.startsWith("http://", ignoreCase = true) || input.startsWith("https://", ignoreCase = true)) {
        return ApTarget.Actor(actorUrl(input))
    }
    return ApTarget.Nick(parseHandle(input))
}

internal fun canonicalHandle(handle: ApHandle): String = "@${handle.user}@${handle.instance}"

internal fun webfingerUrl(handle: ApHandle): String =
    "https://${handle.instance}/.well-known/webfinger?resource=acct:${handle.user}@${handle.instance}"

private fun badActor(message: String): Nothing = throw ApiException(HttpStatus.BAD_REQUEST, message)

/** An actor URL must be https with a public host and a non-root path. */
internal fun actorUrl(raw: String): String {
    val url = safeHttpUrl(raw) ?: badActor("Invalid actor URL")
    val uri = runCatching { URI(url) }.getOrNull() ?: badActor("Invalid actor URL")
    val problem = actorUrlProblem(uri)
    if (problem != null) badActor(problem)
    validateInstance(uri.host)
    return url
}

private fun actorUrlProblem(uri: URI): String? = when {
    !uri.scheme.equals("https", ignoreCase = true) -> "Actor URL must be https"
    uri.port != -1 -> "Instance must be a public server"
    uri.path.isNullOrBlank() || uri.path == "/" -> "Not an ActivityPub actor URL"
    else -> null
}

private fun parseHandle(input: String): ApHandle {
    val stripped = input.removePrefix("@").removePrefix("acct:").removeSuffix("@")
    val parts = stripped.split("@")
    if (parts.size != 2) throw ApiException(HttpStatus.BAD_REQUEST, "Invalid handle (want @user@instance)")
    val user = parts[0]
    if (!isValidUser(user)) {
        throw ApiException(HttpStatus.BAD_REQUEST, "Invalid handle (want @user@instance)")
    }
    return ApHandle(user, validateInstance(parts[1]))
}

private fun isValidUser(user: String): Boolean =
    user.isNotEmpty() && user.all { it.isLetterOrDigit() || it == '.' || it == '_' || it == '-' }
