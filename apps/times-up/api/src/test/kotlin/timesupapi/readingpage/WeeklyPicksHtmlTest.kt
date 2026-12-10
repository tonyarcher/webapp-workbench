package timesupapi.readingpage

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class WeeklyPicksHtmlTest {
    @Test
    fun escapesEverythingAndLinksSafeUrls() {
        val html = weeklyPicksHtml(
            "my-week",
            "Week of <x>",
            listOf(
                WeeklyPickEntry(
                    articleTitle = "A <script>alert(1)</script> title",
                    articleLink = "https://example.com/a?x=1&y=2",
                    quote = "\"quoted\" & <b>bold</b>",
                    note = "it's mine",
                    highlightedAtEpochMs = 1L,
                ),
            ),
        )
        assertFalse(html.contains("<script>"))
        assertTrue(html.contains("&lt;script&gt;"))
        assertTrue(html.contains("&quot;quoted&quot; &amp; &lt;b&gt;bold&lt;/b&gt;"))
        assertTrue(html.contains("it&#39;s mine"))
        assertTrue(html.contains("href=\"https://example.com/a?x=1&amp;y=2\""))
        assertTrue(html.contains("Week of &lt;x&gt;"))
    }

    @Test
    fun unsafeLinkRendersPlainTitleAndEmptyWeekSaysSo() {
        val html = weeklyPicksHtml(
            "s",
            "label",
            listOf(WeeklyPickEntry("T", "javascript:alert(1)", "q", null, 0L)),
        )
        assertFalse(html.contains("javascript:"))
        assertTrue(html.contains("<h2>T</h2>"))
        val empty = weeklyPicksHtml("s", "label", emptyList())
        assertTrue(empty.contains("No highlights this week."))
        assertEquals(emptyList<String>(), emptyList<String>())
    }
}
