package timesupapi.interests

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class InterestHighlightServiceTest {
    private val service = InterestHighlightService()

    @Test
    fun extractsTheSentenceMatchingTheInterest() {
        val text = "Markets fell on Tuesday. Energy prices surged after the announcement. Analysts expect more."
        val highlight = service.why("a1", "Energy", text)
        assertEquals("Energy prices surged after the announcement.", highlight.why)
    }

    @Test
    fun matchingIsCaseInsensitiveAndMultiWord() {
        val text = "Local News Briefing. The local news desk follows the vote."
        val highlight = service.why("a1", "local news", text)
        assertEquals("Local News Briefing.", highlight.why)
    }

    @Test
    fun fallsBackToThePlainReasonWhenNoSentenceMatches() {
        val highlight = service.why("a1", "Energy", "Cooking recipes and travel tips.")
        assertEquals("Matches interest: Energy", highlight.why)
    }

    @Test
    fun fallsBackWhenTextIsEmpty() {
        assertEquals("Matches interest: Energy", service.why("a1", "Energy", "").why)
        assertEquals("Matches interest: Energy", service.why("a1", "Energy").why)
    }

    @Test
    fun boundsLongHighlights() {
        val sentence = "Energy " + "x".repeat(400) + " end."
        val highlight = service.why("a1", "Energy", sentence)
        assertTrue(highlight.why.length <= 200, "highlight was ${highlight.why.length} chars")
    }

    @Test
    fun extractReturnsNullWhenNoSentenceMatches() {
        assertEquals(null, service.extract("Cooking recipes and travel tips.", "Energy"))
    }

    @Test
    fun abbreviationSplitsAreAcceptedHeuristicFragments() {
        // Bounded heuristic: "Dr." splits off; the matching fragment is
        // still a faithful, bounded highlight.
        val text = "Dr. Smith said Energy prices rose today."
        assertEquals("Smith said Energy prices rose today.", service.why("a1", "Energy", text).why)
    }
}
