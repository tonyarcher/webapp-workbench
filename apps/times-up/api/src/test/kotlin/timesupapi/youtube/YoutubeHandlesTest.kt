package timesupapi.youtube

import timesupapi.platform.ApiException
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertIs

class YoutubeHandlesTest {
    @Test
    fun atHandleParses() {
        val target = parseYoutubeInput("@alice.bsky.social")
        assertEquals("alice.bsky.social", assertIs<YoutubeTarget.Handle>(target).name)
    }

    @Test
    fun bareHandleParses() {
        val target = parseYoutubeInput("alice.bsky.social")
        assertEquals("alice.bsky.social", assertIs<YoutubeTarget.Handle>(target).name)
    }

    @Test
    fun channelIdParses() {
        val id = "UC12345678901234567890ab"
        assertEquals(id, assertIs<YoutubeTarget.ChannelId>(parseYoutubeInput(id)).id)
    }

    @Test
    fun playlistIdParses() {
        val target = parseYoutubeInput("UU12345678901234567890")
        assertEquals("UU12345678901234567890", assertIs<YoutubeTarget.PlaylistId>(target).id)
    }

    @Test
    fun channelUrlParses() {
        val target = parseYoutubeInput("https://www.youtube.com/channel/UC12345678901234567890ab")
        assertEquals("UC12345678901234567890ab", assertIs<YoutubeTarget.ChannelId>(target).id)
    }

    @Test
    fun handleUrlParses() {
        val target = parseYoutubeInput("https://www.youtube.com/@alice.bsky.social")
        assertEquals("alice.bsky.social", assertIs<YoutubeTarget.Handle>(target).name)
    }

    @Test
    fun playlistUrlParses() {
        val target = parseYoutubeInput("https://www.youtube.com/playlist?list=PL1234567890123456")
        assertEquals("PL1234567890123456", assertIs<YoutubeTarget.PlaylistId>(target).id)
    }

    @Test
    fun videosFeedUrlParses() {
        val target = parseYoutubeInput("https://www.youtube.com/feeds/videos.xml?channel_id=UC12345678901234567890ab")
        assertEquals("UC12345678901234567890ab", assertIs<YoutubeTarget.ChannelId>(target).id)
    }

    @Test
    fun badInputsRejected() {
        val bad =
            listOf("", "@", "no spaces allowed", "https://example.com/@alice", "https://youtu.be/abc123")
        for (input in bad) {
            assertFailsWith<ApiException>(input) { parseYoutubeInput(input) }
        }
    }

    @Test
    fun singleWordHandleParses() {
        assertEquals("google", assertIs<YoutubeTarget.Handle>(parseYoutubeInput("@google")).name)
    }

    @Test
    fun playlistFeedUrlParses() {
        val target = parseYoutubeInput("https://www.youtube.com/feeds/videos.xml?playlist_id=PL1234567890123456")
        assertEquals("PL1234567890123456", assertIs<YoutubeTarget.PlaylistId>(target).id)
    }

    @Test
    fun feedUrlWithoutIdsRejected() {
        assertFailsWith<ApiException> { parseYoutubeInput("https://www.youtube.com/feeds/videos.xml?foo=bar") }
        assertFailsWith<ApiException> {
            parseYoutubeInput("https://www.youtube.com/feeds/videos.xml?channel_id=UCshort")
        }
    }

    @Test
    fun legacyUserUrlParsesToHandle() {
        val target = parseYoutubeInput("https://www.youtube.com/user/alicefilms")
        assertEquals("alicefilms", assertIs<YoutubeTarget.Handle>(target).name)
    }

    @Test
    fun unknownYoutubePathRejected() {
        assertFailsWith<ApiException> { parseYoutubeInput("https://www.youtube.com/watch?v=abc123") }
        assertFailsWith<ApiException> { parseYoutubeInput("https://www.youtube.com/channel/UCshort") }
    }

    @Test
    fun playlistUrlWithoutValidListRejected() {
        assertFailsWith<ApiException> { parseYoutubeInput("https://www.youtube.com/playlist") }
        assertFailsWith<ApiException> { parseYoutubeInput("https://www.youtube.com/playlist?list=short") }
    }

    @Test
    fun malformedUrlRejected() {
        assertFailsWith<ApiException> { parseYoutubeInput("https://exa mple.com/@alice") }
    }

    @Test
    fun videosFeedUrlForHandleThrows() {
        assertFailsWith<IllegalStateException> { videosFeedUrl(YoutubeTarget.Handle("alice")) }
    }

    @Test
    fun videosFeedUrlForChannelAndPlaylist() {
        assertEquals(
            "https://www.youtube.com/feeds/videos.xml?channel_id=UC12345678901234567890ab",
            videosFeedUrl(YoutubeTarget.ChannelId("UC12345678901234567890ab")),
        )
        assertEquals(
            "https://www.youtube.com/feeds/videos.xml?playlist_id=PL1234567890123456",
            videosFeedUrl(YoutubeTarget.PlaylistId("PL1234567890123456")),
        )
    }
}
