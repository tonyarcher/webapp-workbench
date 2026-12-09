package timesupapi.reddit

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

private const val NOW = 1_790_000_000_000L

private fun child(
    id: String = "abc123",
    title: String = "Hello Reddit",
    selftext: String = "body text",
    score: Int = 42,
    comments: Int = 7,
    flair: String? = "News",
    thumbnail: String = "self",
    createdUtc: Double = 1793527200.0,
    author: String = "alice",
    permalink: String = "/r/programming/comments/abc123/hello_reddit/",
): String {
    val flairJson = flair?.let { """"link_flair_text":"$it","""" } ?: ""
    return """{"kind":"t3","data":{"id":"$id","name":"t3_$id","title":"$title",""" +
        """"selftext":"$selftext","selftext_html":null,"score":$score,"num_comments":$comments,$flairJson"author":"$author","permalink":"$permalink","created_utc":$createdUtc,"thumbnail":"$thumbnail"}}"""
}

private fun listing(vararg children: String) =
    """{"kind":"Listing","data":{"children":[${children.joinToString(",")}]}}"""

class RedditNormalizeTest {
    @Test
    fun plainPostNormalizesWithSignals() {
        val items = normalizeListing(listing(child()), NOW)
        assertEquals(1, items.size)
        val item = items[0]
        assertEquals("t3_abc123", item.guid)
        assertEquals("Hello Reddit", item.title)
        assertEquals("https://www.reddit.com/r/programming/comments/abc123/hello_reddit/", item.link)
        assertEquals("u/alice", item.author)
        assertEquals(1793527200000L, item.published)
        val summary = item.summary ?: ""
        assertTrue(summary.contains("[News]"), summary)
        assertTrue(summary.contains("42 pts"), summary)
        assertTrue(summary.contains("7 comments"), summary)
        assertNull(item.media)
    }

    @Test
    fun thumbnailUrlBecomesMedia() {
        val items = normalizeListing(listing(child(thumbnail = "https://b.thumbs.redditmedia.com/x.jpg")), NOW)
        assertEquals("https://b.thumbs.redditmedia.com/x.jpg", items[0].media)
    }

    @Test
    fun previewImageUsedWhenThumbnailPlaceholder() {
        val withPreview = child().replace(
            """"thumbnail":"self"""",
            """"thumbnail":"self","preview":{"images":[{"source":{"url":"https://preview.redd.it/x.jpg?width=1080&amp;auto=webp"}}]}"""",
        )
        val items = normalizeListing(listing(withPreview), NOW)
        assertEquals("https://preview.redd.it/x.jpg?width=1080&auto=webp", items[0].media)
    }

    @Test
    fun htmlSelftextDecodedToContent() {
        val withHtml = child(selftext = "").replace(
            """"selftext_html":null"""",
            """"selftext_html":"&lt;p&gt;rich &lt;b&gt;body&lt;/b&gt;&lt;/p&gt;"""",
        )
        val items = normalizeListing(listing(withHtml), NOW)
        assertTrue(items[0].content!!.contains("rich"), items[0].content)
        assertTrue(items[0].content!!.contains("<p>"), items[0].content)
    }

    @Test
    fun blankTitleSkipped() {
        assertEquals(0, normalizeListing(listing(child(title = "")), NOW).size)
    }

    @Test
    fun missingPermalinkTitleSkipped() {
        val noLink = child().replace(
            """"permalink":"/r/programming/comments/abc123/hello_reddit/"""",
            """"permalink":""""",
        )
        assertEquals(0, normalizeListing(listing(noLink), NOW).size)
    }

    @Test
    fun sortedDescAndCapped() {
        val many = (0 until 55).map { i -> child(id = "id$i", createdUtc = 1793527200.0 + i) }
        val items = normalizeListing(listing(*many.toTypedArray()), NOW)
        assertEquals(50, items.size)
        assertTrue(items.zipWithNext().all { (a, b) -> a.published >= b.published })
    }

    @Test
    fun badJsonAndMissingChildrenEmpty() {
        assertEquals(0, normalizeListing("not json", NOW).size)
        assertEquals(0, normalizeListing("{}", NOW).size)
        assertEquals(0, normalizeListing("[]", NOW).size)
    }

    @Test
    fun missingCreatedFallsBackToNow() {
        val noCreated = child(createdUtc = 0.0)
        val items = normalizeListing(listing(noCreated), NOW)
        assertEquals(NOW, items[0].published)
    }
}
