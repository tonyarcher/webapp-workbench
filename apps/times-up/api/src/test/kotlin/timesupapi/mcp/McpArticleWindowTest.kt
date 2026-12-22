package timesupapi.mcp

import kotlin.test.Test
import kotlin.test.assertEquals

class McpArticleWindowTest {
    @Test
    fun defaultsAreTheFirstPage() {
        assertEquals(SearchWindow(start = 0, size = 10), searchWindow(limit = null, offset = null))
    }

    @Test
    fun limitIsClamped() {
        assertEquals(50, searchWindow(limit = 999, offset = null).size)
        assertEquals(1, searchWindow(limit = 0, offset = null).size)
    }

    @Test
    fun offsetIsClampedAndKept() {
        assertEquals(500, searchWindow(limit = null, offset = 9999).start)
        assertEquals(20, searchWindow(limit = 10, offset = 20).start)
    }
}
