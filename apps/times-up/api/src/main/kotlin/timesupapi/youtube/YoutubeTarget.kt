package timesupapi.youtube

import org.springframework.http.HttpStatus
import timesupapi.platform.ApiException

/** A parsed YouTube target: a channel handle, a channel ID, or a playlist ID. */
internal sealed interface YoutubeTarget {
    data class Handle(val name: String) : YoutubeTarget
    data class ChannelId(val id: String) : YoutubeTarget
    data class PlaylistId(val id: String) : YoutubeTarget
}

private val CHANNEL_ID_RE = Regex("^UC[A-Za-z0-9_-]{22}$")
private val PLAYLIST_ID_RE = Regex("^(PL|UU|OL|LL|FL)[A-Za-z0-9_-]{16,}$")
private val HANDLE_RE = Regex("^[A-Za-z0-9._-]+$")
private const val FEEDS_PREFIX = "https://www.youtube.com/feeds/videos.xml?"

/** Parses handles, channel/playlist IDs, channel URLs, and videos.xml feed URLs. */
internal fun parseYoutubeInput(raw: String?): YoutubeTarget {
    val input = raw?.trim().orEmpty()
    if (input.isEmpty()) throw ApiException(HttpStatus.BAD_REQUEST, "Enter a YouTube handle, channel, or playlist")
    if (input.startsWith(FEEDS_PREFIX)) return targetFromFeedUrl(input)
    if (input.startsWith("http://", ignoreCase = true) || input.startsWith("https://", ignoreCase = true)) {
        return targetFromUrl(input)
    }
    return when {
        CHANNEL_ID_RE.matches(input) -> YoutubeTarget.ChannelId(input)
        PLAYLIST_ID_RE.matches(input) -> YoutubeTarget.PlaylistId(input)
        else -> YoutubeTarget.Handle(validateHandle(input.removePrefix("@")))
    }
}

private fun targetFromFeedUrl(url: String): YoutubeTarget {
    val query = url.substringAfter('?')
    val params = query.split('&').associate { it.substringBefore('=') to it.substringAfter('=', "") }
    params["channel_id"]?.takeIf { CHANNEL_ID_RE.matches(it) }?.let { return YoutubeTarget.ChannelId(it) }
    params["playlist_id"]?.takeIf { PLAYLIST_ID_RE.matches(it) }?.let { return YoutubeTarget.PlaylistId(it) }
    throw ApiException(HttpStatus.BAD_REQUEST, "Feed URL needs a channel_id or playlist_id")
}

private fun targetFromUrl(url: String): YoutubeTarget {
    val uri = runCatching { java.net.URI(url) }.getOrNull()
        ?: throw ApiException(HttpStatus.BAD_REQUEST, "Invalid YouTube URL")
    if (uri.host?.lowercase() !in YOUTUBE_HOSTS) {
        throw ApiException(HttpStatus.BAD_REQUEST, "Not a YouTube URL")
    }
    return targetFromPath(uri)
}

private fun targetFromPath(uri: java.net.URI): YoutubeTarget {
    val path = uri.path.orEmpty()
    val segments = path.split('/').filter { it.isNotEmpty() }
    return when {
        segments.firstOrNull() == "channel" && segments.getOrNull(1)?.let { CHANNEL_ID_RE.matches(it) } == true ->
            YoutubeTarget.ChannelId(segments[1])

        segments.firstOrNull() == "playlist" -> playlistFromQuery(uri)

        segments.firstOrNull()?.startsWith("@") == true ->
            YoutubeTarget.Handle(validateHandle(segments[0].removePrefix("@")))

        segments.firstOrNull() == "user" && segments.getOrNull(1)?.let { HANDLE_RE.matches(it) } == true ->
            YoutubeTarget.Handle(segments[1])

        else -> throw ApiException(HttpStatus.BAD_REQUEST, "Not a YouTube channel or playlist URL")
    }
}

private fun playlistFromQuery(uri: java.net.URI): YoutubeTarget.PlaylistId {
    val list = uri.query.orEmpty().split('&')
        .firstOrNull { it.startsWith("list=") }?.substringAfter('=')
    if (list == null || !PLAYLIST_ID_RE.matches(list)) {
        throw ApiException(HttpStatus.BAD_REQUEST, "Playlist URL needs a valid list id")
    }
    return YoutubeTarget.PlaylistId(list)
}

private fun validateHandle(raw: String): String {
    val handle = raw.trim()
    if (!HANDLE_RE.matches(handle)) throw ApiException(HttpStatus.BAD_REQUEST, "Invalid YouTube handle")
    return handle
}

private val YOUTUBE_HOSTS = setOf("youtube.com", "www.youtube.com")

/** Canonical videos.xml feed URL for a channel or playlist (the stored feed URL). */
internal fun videosFeedUrl(target: YoutubeTarget): String = when (target) {
    is YoutubeTarget.ChannelId -> "$FEEDS_PREFIX" + "channel_id=${target.id}"
    is YoutubeTarget.PlaylistId -> "$FEEDS_PREFIX" + "playlist_id=${target.id}"
    is YoutubeTarget.Handle -> throw IllegalStateException("handle must be resolved first")
}
