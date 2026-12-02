package timesupapi.feeds

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import org.mockito.kotlin.mock
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever

class FeedDedupControllerTest {
    private val service: FeedDedupService = mock()
    private val controller = FeedDedupController(service)

    @Test
    fun duplicatesDelegates() {
        val response = FeedDuplicatesJson(emptyList())
        whenever(service.detect()).thenReturn(response)

        val result = controller.duplicates()

        assertEquals(response, result)
        verify(service).detect()
    }

    @Test
    fun mergeDelegates() {
        val body = FeedMergeBody("a", listOf("b"))
        val response = FeedMergeJson("a", listOf("b"), 1, 2)
        whenever(service.merge(body)).thenReturn(response)

        val result = controller.merge(body)

        assertEquals(response, result)
        verify(service).merge(body)
    }
}
