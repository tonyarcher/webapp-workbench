package timesupapi.youtube

import org.springframework.http.HttpStatus
import org.springframework.stereotype.Service
import timesupapi.fetch.PageFetcher
import timesupapi.platform.ApiException
import timesupapi.platform.safeHttpUrl

private const val MAX_ERROR_CHARS = 120
private const val CHANNEL_ID_CHARS = 24

/** A resolved YouTube source: channel or playlist identity for display and feeds. */
data class YoutubeSource(
    val kind: String,
    val channelId: String?,
    val playlistId: String?,
    val handle: String?,
    val title: String,
    val pageUrl: String,
    val avatarUrl: String?,
)

/**
 * Resolves handles and IDs through the public channel/playlist pages. The
 * videos.xml feed itself needs no key; pages are fetched via the SSRF-safe
 * page fetcher (robots-aware, pinned DNS).
 */
@Service
class YoutubeResolver(private val pages: PageFetcher) {
    fun resolve(raw: String?): YoutubeSource = when (val target = parseYoutubeInput(raw)) {
        is YoutubeTarget.Handle -> channelFromPage("https://www.youtube.com/@${target.name}", target.name)
        is YoutubeTarget.ChannelId -> channelFromPage("https://www.youtube.com/channel/${target.id}", null)
        is YoutubeTarget.PlaylistId -> playlistFromPage(target.id)
    }

    private fun channelFromPage(url: String, handle: String?): YoutubeSource {
        val html = fetchPage(url)
        val channelId = extractChannelId(html)
            ?: throw ApiException(HttpStatus.NOT_FOUND, "No such YouTube channel")
        val foundHandle = handle ?: handleOf(html)
        return YoutubeSource(
            kind = KIND_CHANNEL,
            channelId = channelId,
            playlistId = null,
            handle = foundHandle,
            title = pageTitle(html, channelId),
            pageUrl = "https://www.youtube.com/channel/$channelId",
            avatarUrl = metaContent(html, "og:image")?.let { safeHttpUrl(it) },
        )
    }

    private fun playlistFromPage(playlistId: String): YoutubeSource {
        val url = "https://www.youtube.com/playlist?list=$playlistId"
        val html = fetchPage(url)
        val title = metaContent(html, "og:title")?.removeSuffix(" - YouTube")?.trim().orEmpty()
        return YoutubeSource(
            kind = KIND_PLAYLIST,
            channelId = null,
            playlistId = playlistId,
            handle = null,
            title = title.ifEmpty { "Playlist" },
            pageUrl = url,
            avatarUrl = metaContent(html, "og:image")?.let { safeHttpUrl(it) },
        )
    }

    private fun fetchPage(url: String): String = try {
        pages.fetchHtml(url)
    } catch (err: IllegalStateException) {
        throw ApiException(HttpStatus.NOT_FOUND, capped(err.message ?: "fetch failed"), err)
    } catch (err: IllegalArgumentException) {
        throw ApiException(HttpStatus.BAD_REQUEST, capped(err.message ?: "bad url"), err)
    }

    private companion object {
        const val KIND_CHANNEL = "channel"
        const val KIND_PLAYLIST = "playlist"
    }
}

/** Channel ID from canonical link or embedded JSON; null when absent. */
internal fun extractChannelId(html: String): String? = CANONICAL_CHANNEL.find(html)?.groupValues?.get(1)
    ?: CHANNEL_ID_JSON.find(html)?.groupValues?.get(1)

private val CANONICAL_CHANNEL =
    Regex("""<link rel="canonical" href="https://www.youtube.com/channel/(UC[A-Za-z0-9_-]{22})"""")
private val CHANNEL_ID_JSON = Regex(""""channelId":"(UC[A-Za-z0-9_-]{22})"""")

/** Handle from the canonical @handle URL when the page advertises one. */
internal fun handleOf(html: String): String? = CANONICAL_HANDLE.find(html)?.groupValues?.get(1)

private val CANONICAL_HANDLE = Regex("""<link rel="canonical" href="https://www.youtube.com/@([A-Za-z0-9._-]+)"""")

/** og:title / title text for display; falls back to the channel ID. */
internal fun pageTitle(html: String, channelId: String): String {
    val og = metaContent(html, "og:title")?.removeSuffix(" - YouTube")?.trim().orEmpty()
    if (og.isNotEmpty()) return og
    val title = TITLE_TAG.find(html)?.groupValues?.get(1)?.trim().orEmpty()
    return title.removeSuffix(" - YouTube").trim().ifEmpty { channelId }
}

private val TITLE_TAG = Regex("<title>([^<]+)</title>", RegexOption.IGNORE_CASE)

/** Meta content for property/name="<property>" in either attribute order. */
internal fun metaContent(html: String, property: String): String? =
    metaRegex(property, true).find(html)?.groupValues?.get(1)
        ?: metaRegex(property, false).find(html)?.groupValues?.get(1)

private fun metaRegex(property: String, propertyFirst: Boolean): Regex = if (propertyFirst) {
    Regex("""<meta[^>]*(?:property|name)="$property"[^>]*content="([^"]*)"""", RegexOption.IGNORE_CASE)
} else {
    Regex("""<meta[^>]*content="([^"]*)"[^>]*(?:property|name)="$property"""", RegexOption.IGNORE_CASE)
}

internal fun capped(message: String): String =
    if (message.length <= MAX_ERROR_CHARS) message else message.take(MAX_ERROR_CHARS)
