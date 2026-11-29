package timesupapi.interests

import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import org.mockito.kotlin.mock
import org.mockito.kotlin.whenever
import org.springframework.http.HttpStatus
import timesupapi.platform.ApiException
import kotlin.test.assertEquals

class InterestPreviewControllerTest {
    private val flags: InterestFlagsService = mock()

    @Test
    fun `disabled import hides preview`() {
        whenever(flags.flags()).thenReturn(InterestFlags(false, true, true, true))

        val error = assertThrows<ApiException> { InterestPreviewController(flags).preview(PreviewRequest("Energy")) }

        assertEquals(HttpStatus.NOT_FOUND, error.status)
    }

    @Test
    fun `enabled import previews without writes`() {
        whenever(flags.flags()).thenReturn(InterestFlags(true, true, true, true))

        val result = InterestPreviewController(flags).preview(PreviewRequest("Energy", "Reuters"))

        assertEquals(1, result.topics.unique)
        assertEquals(1, result.sources.unique)
    }
}
