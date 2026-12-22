package timesupapi.feeds

import org.w3c.dom.Document
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class SummaryBoilerplateTest {
    private object Parser : FeedParser {
        override fun parse(doc: Document, fallbackPublished: Long): ParsedFeed = error("not used")
    }

    @Test
    fun dropsPromotionalOnlySummaries() {
        val promotional = listOf(
            "Subscribe: http://goo.gl/abc",
            "Follow us on Twitter @example",
            "Subscribe to our newsletter",
            "Listen to our podcast on Spotify",
        )
        for (text in promotional) {
            assertTrue(isBoilerplateSummary(text), text)
            assertNull(Parser.summaryOf("<p>$text</p>"), text)
        }
    }

    @Test
    fun keepsRealContent() {
        val longBoilerplate = "Subscribe to the newsletter " + "because ".repeat(40)
        val content = listOf(
            "Follow the money behind the AI boom",
            "Cats are great",
            "Donate to support relief efforts after the quake",
            "Support grows for the new housing bill on Twitter",
            "Listen to experts discuss the Apple antitrust case",
            "Watch our interview with the Spotify CEO",
            "Join Facebook whistleblower Frances Haugen live",
            longBoilerplate,
        )
        for (text in content) {
            assertFalse(isBoilerplateSummary(text), text)
        }
        assertEquals("Real summary", Parser.summaryOf("<p>Real summary</p>"))
    }
}
