package timesupapi.atprotocol

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

private const val NOW = 1_790_000_000_000L
private const val POST_URI = "at://did:plc:alice/app.bsky.feed.post/3l2b"

private fun post(
    uri: String = POST_URI,
    text: String = "hello fediverse",
    createdAt: String = "2026-11-01T10:00:00.000Z",
    embed: String = "",
    authorHandle: String = "alice.bsky.social",
): String =
    """{"uri":"$uri","cid":"bafy1","author":{"did":"did:plc:alice","handle":"$authorHandle"},"record":{"${'$'}type":"app.bsky.feed.post","text":"$text","createdAt":"$createdAt"$embed},"indexedAt":"2026-11-01T10:00:01.000Z"}"""

private fun entry(postJson: String, reason: String = "") = """{"post":$postJson$reason}"""

private fun feedPage(vararg entries: String) = """{"feed":[${entries.joinToString(",")}]} """.trim()

class AtprotocolNormalizeTest {
    @Test
    fun plainPostNormalizes() {
        val items = normalizeAuthorFeed(feedPage(entry(post())), NOW)
        assertEquals(1, items.size)
        val item = items[0]
        assertEquals(POST_URI, item.guid)
        assertEquals("https://bsky.app/profile/alice.bsky.social/post/3l2b", item.link)
        assertEquals("hello fediverse", item.title)
        assertEquals("@alice.bsky.social", item.author)
    }

    @Test
    fun repostSharesGuidWithOriginal() {
        val reason = ""","reason":{"${'$'}type":"app.bsky.feed.defs#reasonRepost",""" +
            """"by":{"did":"did:plc:bob","handle":"bob.bsky.social"}}"""
        val items = normalizeAuthorFeed(feedPage(entry(post()), entry(post(), reason)), NOW)
        assertEquals(2, items.size)
        assertEquals(items[0].guid, items[1].guid)
    }

    @Test
    fun imageEmbedBecomesMedia() {
        val embed = ""","embed":{"${'$'}type":"app.bsky.embed.images#view",""" +
            """"images":[{"thumb":"https://cdn.bsky.app/t.jpg","fullsize":"https://cdn.bsky.app/f.jpg"}]}"""
        val items = normalizeAuthorFeed(feedPage(entry(post(embed = embed))), NOW)
        assertEquals("https://cdn.bsky.app/f.jpg", items[0].media)
    }

    @Test
    fun videoEmbedBecomesMedia() {
        val embed = ""","embed":{"${'$'}type":"app.bsky.embed.video#view",""" +
            """"playlist":"https://video.bsky.app/p.m3u8","thumbnail":"https://video.bsky.app/t.jpg"}"""
        val items = normalizeAuthorFeed(feedPage(entry(post(embed = embed))), NOW)
        assertEquals("https://video.bsky.app/p.m3u8", items[0].media)
    }

    @Test
    fun externalEmbedThumbBecomesMedia() {
        val embed = ""","embed":{"${'$'}type":"app.bsky.embed.external#view",""" +
            """"external":{"uri":"https://example.com/a","thumb":"https://example.com/t.jpg"}}"""
        val items = normalizeAuthorFeed(feedPage(entry(post(embed = embed))), NOW)
        assertEquals("https://example.com/t.jpg", items[0].media)
    }

    @Test
    fun recordWithMediaUsesInnerMedia() {
        val embed = ""","embed":{"${'$'}type":"app.bsky.embed.recordWithMedia#view",""" +
            """"record":{"${'$'}type":"app.bsky.embed.record#view","record":{}},""" +
            """"media":{"${'$'}type":"app.bsky.embed.images#view","images":[{"fullsize":"https://cdn.bsky.app/m.jpg"}]}}"""
        val items = normalizeAuthorFeed(feedPage(entry(post(embed = embed))), NOW)
        assertEquals("https://cdn.bsky.app/m.jpg", items[0].media)
    }

    @Test
    fun quoteTextAppendsToSummary() {
        val embed = ""","embed":{"${'$'}type":"app.bsky.embed.record#view",""" +
            """"record":{"author":{"handle":"bob.bsky.social"},"value":{"text":"quoted words"}}}"""
        val items = normalizeAuthorFeed(feedPage(entry(post(embed = embed))), NOW)
        assertTrue(items[0].summary!!.contains("Quoting: @bob.bsky.social: quoted words"), items[0].summary)
    }

    @Test
    fun blankTextWithoutMediaSkipped() {
        val items = normalizeAuthorFeed(feedPage(entry(post(text = ""))), NOW)
        assertEquals(0, items.size)
    }

    @Test
    fun nonPostRecordSkipped() {
        val json = post().replace("app.bsky.feed.post", "app.bsky.feed.like")
        val items = normalizeAuthorFeed(feedPage(entry(json)), NOW)
        assertEquals(0, items.size)
    }

    @Test
    fun badUriSkippedAndBadJsonEmpty() {
        val bad = post(uri = "https://example.social/notat")
        assertEquals(0, normalizeAuthorFeed(feedPage(entry(bad)), NOW).size)
        assertEquals(0, normalizeAuthorFeed("not json", NOW).size)
        assertEquals(0, normalizeAuthorFeed("[]", NOW).size)
    }

    @Test
    fun sortedDescAndCapped() {
        val entries = (0 until 55).map { i ->
            entry(
                post(
                    uri = "at://did:plc:alice/app.bsky.feed.post/p$i",
                    createdAt = "2026-11-01T10:00:%02d.000Z".format(i % 60),
                ),
            )
        }
        val items = normalizeAuthorFeed(feedPage(*entries.toTypedArray()), NOW)
        assertEquals(50, items.size)
        assertTrue(items.zipWithNext().all { (a, b) -> a.published >= b.published })
    }

    @Test
    fun missingCreatedAtFallsBackToIndexedAt() {
        val json = post().replace(""""createdAt":"2026-11-01T10:00:00.000Z",""", "")
        val items = normalizeAuthorFeed(feedPage(entry(json)), NOW)
        assertEquals(1, items.size)
        assertTrue(items[0].published > 0L)
    }

    @Test
    fun multilineTextBecomesParagraphs() {
        val items = normalizeAuthorFeed(feedPage(entry(post(text = "one\\ntwo"))), NOW)
        assertNull(null, items[0].media)
        assertTrue(items[0].content!!.contains("<p>one"), items[0].content)
    }

    @Test
    fun entryWithoutPostOrRecordSkipped() {
        assertEquals(0, normalizeAuthorFeed(feedPage("{}"), NOW).size)
        val noRecord = """{"uri":"$POST_URI","author":{"handle":"alice.bsky.social"}}"""
        assertEquals(0, normalizeAuthorFeed(feedPage(entry(noRecord)), NOW).size)
    }

    @Test
    fun recordWithoutTypeAccepted() {
        val json = """{"uri":"$POST_URI","author":{"handle":"alice.bsky.social"},""" +
            """"record":{"text":"typedless","createdAt":"2026-11-01T10:00:00.000Z"},"indexedAt":"2026-11-01T10:00:00.000Z"}"""
        val items = normalizeAuthorFeed(feedPage(entry(json)), NOW)
        assertEquals(1, items.size)
        assertEquals("typedless", items[0].title)
    }

    @Test
    fun authorWithoutHandleSkipped() {
        val json = post().replace(
            "\"handle\":\"alice.bsky.social\"",
            "\"did\":\"did:plc:alice\"",
        )
        assertEquals(0, normalizeAuthorFeed(feedPage(entry(json)), NOW).size)
    }

    @Test
    fun mediaOnlyPostHasNoSummaryOrContent() {
        val embed = ""","embed":{"{'$'}type":"app.bsky.embed.images#view",""" +
            """"images":[{"fullsize":"https://cdn.bsky.app/f.jpg"}]}"""
        val items = normalizeAuthorFeed(feedPage(entry(post(text = "", embed = embed))), NOW)
        assertEquals(1, items.size)
        assertEquals("Post by @alice.bsky.social", items[0].title)
        assertNull(items[0].summary)
        assertNull(items[0].content)
    }

    @Test
    fun badTimestampsFallBackToNow() {
        val json = post(createdAt = "garbage").replace("2026-11-01T10:00:01.000Z", "also-garbage")
        val items = normalizeAuthorFeed(feedPage(entry(json)), NOW)
        assertEquals(NOW, items[0].published)
    }

    @Test
    fun unknownEmbedTypeUsesImageFallback() {
        val embed = ""","embed":{"{'$'}type":"app.bsky.embed.unknown#view",""" +
            """"images":[{"fullsize":"https://cdn.bsky.app/u.jpg"}]}"""
        val items = normalizeAuthorFeed(feedPage(entry(post(embed = embed))), NOW)
        assertEquals("https://cdn.bsky.app/u.jpg", items[0].media)
    }

    @Test
    fun externalWithoutThumbHasNoMedia() {
        val embed = ""","embed":{"{'$'}type":"app.bsky.embed.external#view",""" +
            """"external":{"uri":"https://example.com/a"}}"""
        val items = normalizeAuthorFeed(feedPage(entry(post(embed = embed))), NOW)
        assertEquals(1, items.size)
        assertNull(items[0].media)
    }

    @Test
    fun videoThumbnailOnlyBecomesMedia() {
        val embed = ""","embed":{"${'$'}type":"app.bsky.embed.video#view",""" +
            """"thumbnail":"https://video.bsky.app/t.jpg"}"""
        val items = normalizeAuthorFeed(feedPage(entry(post(embed = embed))), NOW)
        assertEquals("https://video.bsky.app/t.jpg", items[0].media)
    }

    @Test
    fun recordWithMediaQuoteAppendsToSummary() {
        val embed = ",\"embed\":{\"${'$'}type\":\"app.bsky.embed.recordWithMedia#view\"," +
            """"record":{"${'$'}type":"app.bsky.embed.record#view",""" +
            """"record":{"author":{"handle":"bob.bsky.social"},"value":{"text":"inner quote"}}},""" +
            "\"media\":{\"${'$'}type\":\"app.bsky.embed.images#view\",\"images\":[{\"fullsize\":\"https://cdn.bsky.app/m.jpg\"}]}}"
        val items = normalizeAuthorFeed(feedPage(entry(post(embed = embed))), NOW)
        assertTrue(items[0].summary!!.contains("Quoting: @bob.bsky.social: inner quote"), items[0].summary)
        assertEquals("https://cdn.bsky.app/m.jpg", items[0].media)
    }

    @Test
    fun thumbOnlyImageBecomesMedia() {
        val embed = ""","embed":{"{'$'}type":"app.bsky.embed.images#view",""" +
            """"images":[{"thumb":"https://cdn.bsky.app/only.jpg"}]}"""
        val items = normalizeAuthorFeed(feedPage(entry(post(embed = embed))), NOW)
        assertEquals("https://cdn.bsky.app/only.jpg", items[0].media)
    }
}
