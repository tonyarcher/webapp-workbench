package timesupapi.articles

import timesupapi.platform.ApiException
import java.time.Instant
import java.util.UUID
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

class HomeOptionsTest {
    @Test
    fun defaultsToTodayWithBoundedWindows() {
        val options = parseHomeOptions(HomeRequest())
        assertEquals(HomeMode.TODAY, options.mode)
        assertEquals(3, options.perFolder)
        assertEquals(200, options.candidateLimit)
        assertEquals(true, options.unreadOnly)
        assertEquals(Instant.EPOCH, options.since)
        assertEquals(emptySet(), options.excluded)
        assertEquals(emptyMap(), options.wordMap)
    }

    @Test
    fun parsesInterestingInputs() {
        val folder = UUID.randomUUID()
        val options = parseHomeOptions(
            HomeRequest(
                mode = "interesting",
                perFolder = 5,
                candidateLimit = 400,
                unreadOnly = false,
                since = 1234,
                excludedFolderIds = listOf(folder.toString()),
                wordMap = mapOf("climate" to 2.5, "oil" to -1.0),
                interestingFirst = true,
            ),
        )
        assertEquals(HomeMode.INTERESTING, options.mode)
        assertEquals(5, options.perFolder)
        assertEquals(400, options.candidateLimit)
        assertEquals(false, options.unreadOnly)
        assertEquals(Instant.ofEpochMilli(1234), options.since)
        assertEquals(setOf(folder), options.excluded)
        assertEquals(mapOf("climate" to 2.5, "oil" to -1.0), options.wordMap)
        assertEquals(true, options.interestingFirst)
    }

    @Test
    fun parsesInterestingStrictness() {
        val folder = UUID.randomUUID()
        val options = parseHomeOptions(
            HomeRequest(
                mode = "interesting",
                strictness = 150.0,
                strictnessByFolder = mapOf(folder.toString() to 25.0),
            ),
        )
        assertEquals(100.0, options.strictness)
        assertEquals(25.0, options.strictnessFor(folder))
        assertEquals(100.0, options.strictnessFor(UUID.randomUUID()))
    }

    @Test
    fun rejectsOutOfBoundsAndBadIds() {
        assertFailsWith<ApiException> { parseHomeOptions(HomeRequest(perFolder = 0)) }
        assertFailsWith<ApiException> { parseHomeOptions(HomeRequest(perFolder = 201)) }
        assertFailsWith<ApiException> { parseHomeOptions(HomeRequest(candidateLimit = 0)) }
        assertFailsWith<ApiException> { parseHomeOptions(HomeRequest(candidateLimit = 501)) }
        assertFailsWith<ApiException> { parseHomeOptions(HomeRequest(mode = "everything")) }
        assertFailsWith<ApiException> { parseHomeOptions(HomeRequest(excludedFolderIds = listOf("not-a-uuid"))) }
        assertFailsWith<ApiException> { parseHomeOptions(HomeRequest(wordMap = mapOf(" " to 1.0))) }
        assertFailsWith<ApiException> { parseHomeOptions(HomeRequest(wordMap = mapOf("x" to Double.NaN))) }
    }

    @Test
    fun rejectsAnOversizedWordMap() {
        val map = (1..2001).associate { "w$it" to 1.0 }
        assertFailsWith<ApiException> { parseHomeOptions(HomeRequest(wordMap = map)) }
    }
}
