package siloapi.library

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class LibraryPolicyTest {
    @Test
    fun `retention days defaults parses and clamps`() {
        assertEquals(LibraryPolicy.DEFAULT_RETENTION_DAYS, LibraryPolicy.retentionDays(null))
        assertEquals(LibraryPolicy.DEFAULT_RETENTION_DAYS, LibraryPolicy.retentionDays("not-a-number"))
        assertEquals(14L, LibraryPolicy.retentionDays("14"))
        assertEquals(LibraryPolicy.MIN_RETENTION_DAYS, LibraryPolicy.retentionDays("0"))
        assertEquals(LibraryPolicy.MAX_RETENTION_DAYS, LibraryPolicy.retentionDays("9999"))
    }

    @Test
    fun `empty feed pruning defaults and parses booleans`() {
        assertTrue(LibraryPolicy.pruneEmptyFeeds(null))
        assertTrue(LibraryPolicy.pruneEmptyFeeds("not-a-bool"))
        assertFalse(LibraryPolicy.pruneEmptyFeeds("false"))
        assertTrue(LibraryPolicy.pruneEmptyFeeds("true"))
    }
}
