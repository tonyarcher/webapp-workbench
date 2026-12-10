package timesupapi.activitypub

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

private const val HANDLE = "@alice@example.social"
private const val NOW = 1_790_000_000_000L

private fun note(
    id: String = "https://example.social/users/alice/statuses/9",
    content: String = "<p>Hello world</p>",
    extra: String = "",
): String = """{"type":"Note","id":"$id","url":"$id","content":"$content",
    "published":"2026-11-01T10:00:00.000Z","attributedTo":"https://example.social/users/alice"$extra}"""

private fun createOf(noteJson: String, published: String = "2026-11-01T10:00:00.000Z"): String =
    """{"type":"Create","id":"https://example.social/act/1","actor":"https://example.social/users/alice",
    "published":"$published","object":$noteJson}"""

private fun collection(vararg activities: String): String =
    """{"@context":"https://www.w3.org/ns/activitystreams","type":"OrderedCollection",
    "totalItems":${activities.size},"orderedItems":[${activities.joinToString(",")}]}"""

class ActivityPubNormalizeTest {
    @Test
    fun inlineCreateNormalizes() {
        val items = normalizeOutbox(collection(createOf(note())), { null }, HANDLE, NOW)
        assertEquals(1, items.size)
        val item = items[0]
        assertEquals("https://example.social/users/alice/statuses/9", item.guid)
        assertEquals(item.guid, item.link)
        assertEquals("Hello world", item.title)
        assertTrue(item.content!!.contains("Hello world"))
        assertEquals(HANDLE, item.author)
    }

    @Test
    fun contentWarningBecomesTitle() {
        val json = note(extra = ""","summary":"Moth photo"""")
        val items = normalizeOutbox(collection(createOf(json)), { null }, HANDLE, NOW)
        assertEquals(1, items.size)
        assertEquals("Moth photo", items[0].title)
        assertTrue(items[0].summary!!.startsWith("CW: Moth photo"))
    }

    @Test
    fun announceBoostsInlineNoteWithNoteGuid() {
        val activity = """{"type":"Announce","id":"https://other.social/act/2",
            "actor":"https://example.social/users/alice",
            "published":"2026-11-02T10:00:00.000Z","object":${note()}}"""
        val items = normalizeOutbox(collection(activity), { null }, HANDLE, NOW)
        assertEquals(1, items.size)
        assertEquals("https://example.social/users/alice/statuses/9", items[0].guid)
    }

    @Test
    fun stringObjectFetchesNote() {
        val id = "https://example.social/users/alice/statuses/9"
        val activity = """{"type":"Create","id":"https://example.social/act/3",
            "published":"2026-11-01T10:00:00.000Z","object":"$id"}"""
        var calls = 0
        val items = normalizeOutbox(collection(activity), { url ->
            calls++
            if (url == id) note() else null
        }, HANDLE, NOW)
        assertEquals(1, calls)
        assertEquals(1, items.size)
        assertEquals(id, items[0].guid)
    }

    @Test
    fun stringFetchesCappedAtTwenty() {
        val activities = (1..25).joinToString(",") { i ->
            """{"type":"Create","id":"https://example.social/act/$i",
            "published":"2026-11-01T10:00:00.000Z","object":"https://example.social/n/$i"}"""
        }
        var calls = 0
        val items = normalizeOutbox(collection(activities), { url ->
            calls++
            val id = url.substringAfterLast("/")
            note(id = url, content = "<p>post $id</p>")
        }, HANDLE, NOW)
        assertEquals(20, calls)
        assertEquals(20, items.size)
    }

    @Test
    fun imageAttachmentBecomesMedia() {
        val extra = ""","attachment":[{"type":"Document","mediaType":"image/jpeg","url":"""" +
            """https://example.social/media/1.jpg","name":"A moth"}]"""
        val items = normalizeOutbox(collection(createOf(note(extra = extra))), { null }, HANDLE, NOW)
        assertEquals("https://example.social/media/1.jpg", items[0].media)
    }

    @Test
    fun replyStillIngested() {
        val json = note(extra = ""","inReplyTo":"https://example.social/users/bob/statuses/1"""")
        val items = normalizeOutbox(collection(createOf(json)), { null }, HANDLE, NOW)
        assertEquals(1, items.size)
    }

    @Test
    fun articleAcceptedAndQuestionSkipped() {
        val article = """{"type":"Article","id":"https://example.social/p/1",
            "url":"https://example.social/p/1","content":"<p>Long read</p>",
            "published":"2026-11-01T10:00:00.000Z"}"""
        val poll = """{"type":"Question","id":"https://example.social/p/2",
            "url":"https://example.social/p/2","content":"<p>Vote</p>",
            "published":"2026-11-01T10:00:00.000Z"}"""
        val make = { obj: String ->
            """{"type":"Create","id":"https://example.social/act/x","published":"2026-11-01T10:00:00.000Z",
            "object":$obj}"""
        }
        val items = normalizeOutbox(collection(make(article), make(poll)), { null }, HANDLE, NOW)
        assertEquals(1, items.size)
        assertEquals("https://example.social/p/1", items[0].guid)
    }

    @Test
    fun unsafeNoteIdSkipped() {
        val bad = note(id = "javascript:alert(1)")
        val items = normalizeOutbox(collection(createOf(bad), createOf(note())), { null }, HANDLE, NOW)
        assertEquals(1, items.size)
    }

    @Test
    fun itemsSortedDescAndCapped() {
        val activities = (1..60).joinToString(",") { i ->
            val day = (i % 28 + 1).toString().padStart(2, '0')
            createOf(
                note(id = "https://example.social/n/$i", content = "<p>post $i</p>"),
                "2026-10-${day}T10:00:00.000Z",
            )
        }
        val items = normalizeOutbox(collection(activities), { null }, HANDLE, NOW)
        assertEquals(50, items.size)
        assertTrue(items.zipWithNext().all { (a, b) -> a.published >= b.published })
    }

    @Test
    fun firstPageUrlDetected() {
        val inline = """{"type":"OrderedCollection","orderedItems":[]}"""
        assertNull(outboxFirstPageUrl(inline))
        val linked = """{"type":"OrderedCollection","first":"https://example.social/outbox?page=true"}"""
        assertEquals("https://example.social/outbox?page=true", outboxFirstPageUrl(linked))
        assertNull(outboxFirstPageUrl("not json"))
    }

    @Test
    fun missingPublishedFallsBackToNow() {
        val json = """{"type":"Note","id":"https://example.social/n/1",
            "url":"https://example.social/n/1","content":"<p>no date here</p>"}"""
        val items = normalizeOutbox(collection(createOf(json)), { null }, HANDLE, NOW)
        assertEquals(NOW, items[0].published)
    }

    @Test
    fun longContentTitleTruncated() {
        val body = "lorem ipsum ".repeat(30)
        val items = normalizeOutbox(collection(createOf(note(content = "<p>$body</p>"))), { null }, HANDLE, NOW)
        assertNotNull(items[0].title)
        assertTrue(items[0].title.length <= 100)
    }

    @Test
    fun emptyContentWithoutMediaSkipped() {
        val json = """{"type":"Note","id":"https://example.social/n/1",
            "url":"https://example.social/n/1","content":""}"""
        val items = normalizeOutbox(collection(createOf(json)), { null }, HANDLE, NOW)
        assertEquals(0, items.size)
    }

    @Test
    fun mediaOnlyPostFallsBackToPostBy() {
        val extra = ""","attachment":[{"type":"Document","mediaType":"image/jpeg","url":"""" +
            """https://example.social/media/1.jpg"}]"""
        val json = """{"type":"Note","id":"https://example.social/n/1",
            "url":"https://example.social/n/1","content":""$extra}"""
        val items = normalizeOutbox(collection(createOf(json)), { null }, HANDLE, NOW)
        assertEquals(1, items.size)
        assertEquals("Post by $HANDLE", items[0].title)
        assertEquals("https://example.social/media/1.jpg", items[0].media)
    }

    @Test
    fun nonObjectRootYieldsEmpty() {
        assertEquals(0, normalizeOutbox("[]", { null }, HANDLE, NOW).size)
        assertEquals(0, normalizeOutbox("not json", { null }, HANDLE, NOW).size)
    }

    @Test
    fun stringFetchInvalidJsonSkipsNote() {
        val activity = """{"type":"Create","object":"https://example.social/notes/1"}"""
        val items = normalizeOutbox(collection(activity), { "not json" }, HANDLE, NOW)
        assertEquals(0, items.size)
    }

    @Test
    fun unsafeMediaSkippedButItemKept() {
        val extra = ""","attachment":[{"type":"Document","mediaType":"image/jpeg","""" +
            """url":"ftp://example.social/x.jpg"}]"""
        val items = normalizeOutbox(collection(createOf(note(extra = extra))), { null }, HANDLE, NOW)
        assertEquals(1, items.size)
        assertNull(items[0].media)
    }

    @Test
    fun videoObjectAccepted() {
        val json = """{"type":"Video","id":"https://example.social/v/1","url":"https://example.social/v/1","""" +
            """content":"<p>clip</p>","published":"2026-11-01T10:00:00.000Z"}"""
        val items = normalizeOutbox(collection(createOf(json)), { null }, HANDLE, NOW)
        assertEquals(1, items.size)
    }

    @Test
    fun nonPostActivitySkipped() {
        val like = """{"type":"Like","actor":"https://example.social/users/bob",""" +
            """"object":"https://example.social/notes/1"}"""
        val items = normalizeOutbox(collection(like), { null }, HANDLE, NOW)
        assertEquals(0, items.size)
    }

    @Test
    fun nonObjectActivityAndMissingTypeSkipped() {
        val items = normalizeOutbox(collection("\"just-a-string\"", """{"object":{}}"""), { null }, HANDLE, NOW)
        assertEquals(0, items.size)
    }

    @Test
    fun activityWithoutObjectSkipped() {
        val activity = """{"type":"Create","actor":"https://example.social/users/alice"}"""
        val items = normalizeOutbox(collection(activity), { null }, HANDLE, NOW)
        assertEquals(0, items.size)
    }

    @Test
    fun summaryOnlyNoteUsesSummaryAsContent() {
        val json = """{"type":"Note","id":"https://example.social/n/2","url":"https://example.social/n/2",""" +
            """"summary":"only summary","published":"2026-11-01T10:00:00.000Z"}"""
        val items = normalizeOutbox(collection(createOf(json)), { null }, HANDLE, NOW)
        assertEquals(1, items.size)
        assertEquals("only summary", items[0].content)
        assertEquals("only summary", items[0].title)
    }

    @Test
    fun noteWithoutUrlFallsBackToId() {
        val json = """{"type":"Note","id":"https://example.social/n/3","content":"<p>no url</p>",""" +
            """"published":"2026-11-01T10:00:00.000Z"}"""
        val items = normalizeOutbox(collection(createOf(json)), { null }, HANDLE, NOW)
        assertEquals("https://example.social/n/3", items[0].link)
    }

    @Test
    fun emptyWarningFallsBackToPlainTitle() {
        val json = note(extra = ""","summary":""""")
        val items = normalizeOutbox(collection(createOf(json)), { null }, HANDLE, NOW)
        assertEquals("Hello world", items[0].title)
    }

    @Test
    fun nonObjectAttachmentEntriesIgnored() {
        val extra = ""","attachment":["junk",{"type":"Image","mediaType":"image/png",""" +
            """"url":"https://example.social/i.png"}]"""
        val items = normalizeOutbox(collection(createOf(note(extra = extra))), { null }, HANDLE, NOW)
        assertEquals("https://example.social/i.png", items[0].media)
    }

    @Test
    fun firstPageUrlEdgeCases() {
        assertNull(outboxFirstPageUrl("not json"))
        assertNull(outboxFirstPageUrl("[]"))
        assertNull(outboxFirstPageUrl("{}"))
        assertNull(outboxFirstPageUrl("""{"type":"OrderedCollection","totalItems":0}"""))
    }

    @Test
    fun videoAttachmentBecomesMedia() {
        val extra = ""","attachment":[{"type":"Video","mediaType":"video/mp4","url":"https://example.social/v.mp4"}]"""
        val items = normalizeOutbox(collection(createOf(note(extra = extra))), { null }, HANDLE, NOW)
        assertEquals("https://example.social/v.mp4", items[0].media)
    }

    @Test
    fun attachmentWithoutMediaTypeIgnored() {
        val extra = ""","attachment":[{"type":"Document","url":"https://example.social/f.pdf"}]"""
        val items = normalizeOutbox(collection(createOf(note(extra = extra))), { null }, HANDLE, NOW)
        assertEquals(1, items.size)
        assertNull(items[0].media)
    }

    @Test
    fun arrayObjectActivitySkipped() {
        val activity = """{"type":"Create","object":[{"type":"Note"}]}"""
        val items = normalizeOutbox(collection(activity), { null }, HANDLE, NOW)
        assertEquals(0, items.size)
    }
}
