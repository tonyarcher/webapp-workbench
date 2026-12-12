package timesupapi.interests

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

class CoverageGuardTest {
    private val guard = CoverageGuard()

    private fun item(
        id: String,
        source: String,
        host: String = source,
        perspective: String = "general",
        score: Double = 1.0,
    ) = GuardedItem(id, source, host, perspective, score)

    @Test
    fun capsPerSourceKeepingHighestScores() {
        val items = listOf(
            item("a", "Reuters", score = 0.9),
            item("b", "Reuters", score = 0.8),
            item("c", "Reuters", score = 0.7),
            item("d", "AP", score = 0.6),
        )
        val result = guard.apply(items, perSource = 2, perHostFamily = 10, perPerspective = 10, cap = 20)
        assertEquals(listOf("a", "b", "d"), result.kept.map { it.id })
        assertEquals(1, result.dropped)
        assertEquals("1 items held back for coverage", result.gapNote)
    }

    @Test
    fun capsPerHostFamilyAcrossSources() {
        val items = listOf(
            item("a", "S1", host = "bbc.co.uk"),
            item("b", "S2", host = "bbc.co.uk"),
            item("c", "S3", host = "bbc.co.uk"),
        )
        val result = guard.apply(items, perSource = 10, perHostFamily = 2, perPerspective = 10, cap = 20)
        assertEquals(2, result.kept.size)
        assertEquals(1, result.dropped)
    }

    @Test
    fun capsPerPerspective() {
        val items = listOf(
            item("a", "S1", perspective = "left"),
            item("b", "S2", perspective = "left"),
            item("c", "S3", perspective = "right"),
        )
        val result = guard.apply(items, perSource = 10, perHostFamily = 10, perPerspective = 1, cap = 20)
        assertEquals(listOf("a", "c"), result.kept.map { it.id })
    }

    @Test
    fun overallCapAndEmptyInput() {
        val items = (1..5).map { item("a$it", "S$it") }
        val capped = guard.apply(items, perSource = 10, perHostFamily = 10, perPerspective = 10, cap = 3)
        assertEquals(3, capped.kept.size)
        assertEquals(2, capped.dropped)
        val empty = guard.apply(emptyList(), perSource = 1, perHostFamily = 1, perPerspective = 1, cap = 10)
        assertTrue(empty.kept.isEmpty())
        assertNull(empty.gapNote)
    }
}
