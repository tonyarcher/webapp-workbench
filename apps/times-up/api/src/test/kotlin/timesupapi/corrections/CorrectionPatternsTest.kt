package timesupapi.corrections
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNotNull
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class CorrectionPatternsTest {
    private fun kind(title: String, summary: String? = null, excerpt: String? = null): String? =
        CorrectionPatterns.detect(title, summary, excerpt)?.kind

    @Test
    fun retractionBeatsCorrectionWord() {
        assertEquals("retraction", kind("Correction: city retracts marathon claim"))
    }

    @Test
    fun storyWithdrawnIsRetraction() {
        assertEquals("retraction", kind("Briefing", summary = "This story has been withdrawn."))
        assertEquals("retraction", kind("Briefing", excerpt = "We withdraw the earlier claim and retract it."))
    }

    @Test
    fun correctionInSummary() {
        assertEquals(
            "correction",
            kind("Turnout figures", summary = "An earlier report misstated the total. Correction: the figure was 42."),
        )
    }

    @Test
    fun clarificationViaEditorsNote() {
        assertEquals(
            "clarification",
            kind("Policy explainer", excerpt = "Editor's note: this article was updated to clarify the timeline."),
        )
    }

    @Test
    fun clarificationViaEarlierVersion() {
        assertEquals(
            "clarification",
            kind("Guide", summary = "An earlier version of this guide listed the wrong date."),
        )
    }

    @Test
    fun updatePrefixAndPhrase() {
        assertEquals("update", kind("Update: rates hold steady"))
        assertEquals("update", kind("Match report", summary = "This article has been updated with the final score."))
    }

    @Test
    fun priorityAppliesAcrossFields() {
        assertEquals(
            "retraction",
            kind(
                "Correction issued on turnout figures",
                summary = "The paper will retract the endorsement story tomorrow.",
            ),
        )
    }

    @Test
    fun negativesStayQuiet() {
        assertNull(kind("Updated forecast: rain all weekend"))
        assertNull(kind("Troops withdrawn from border region"))
        assertNull(kind("City council approves budget", summary = "The vote was 7-2 after a long debate."))
        assertNull(kind("Marathon route announced", excerpt = "Runners will pass the corrected course map booth."))
        assertNull(
            kind(
                "Convoy arrives",
                summary = "Escorted by military corrections officers, the van reached the warehouse.",
            ),
        )
        assertNull(kind("Spec Q2", summary = "The third edition clarifies Q2 scope and updates requirements."))
    }

    @Test
    fun snippetCarriesMatchedContext() {
        val hit = CorrectionPatterns.detect(
            "News",
            "Long intro sentence here. ".repeat(4) + "Correction: the date was wrong." +
                " trailing detail".repeat(4),
            null,
        )
        assertNotNull(hit)
        assertTrue(hit!!.snippet.contains("Correction"), hit.snippet)
        assertTrue(hit.snippet.startsWith("…"), hit.snippet)
        assertEquals("correction", hit.kind)
    }
}
