package timesupapi.articles

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

class ArticleExcerptTest {
    @Test
    fun summaryIsCappedAtAShortBound() {
        val capped = summaryOf("x".repeat(5_000))
        assertEquals(1_000, capped?.length)
    }

    @Test
    fun shortAndNullSummariesPassThrough() {
        assertEquals("Short summary", summaryOf("Short summary"))
        assertNull(summaryOf(null))
        assertTrue(summaryOf("x".repeat(1_000))?.length == 1_000)
    }
}
