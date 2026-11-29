package timesupapi.interests

import org.junit.jupiter.api.Test
import org.mockito.kotlin.mock
import org.mockito.kotlin.whenever
import java.time.Instant
import java.util.UUID
import kotlin.test.assertEquals
import kotlin.test.assertNull

class SourceSignalServiceTest {
    private val sources: SourceRepo = mock()
    private val service = SourceSignalService(sources)
    private val userId = UUID.randomUUID()

    @Test
    fun `skipped sources do not boost promotion`() {
        whenever(sources.findByUserId(userId)).thenReturn(
            listOf(
                SourceEntity(
                    userId = userId,
                    label = "Reuters",
                    key = "reuters",
                    host = "reuters.com",
                    validated = true,
                    skippedAt = Instant.parse("2026-11-28T12:00:00Z"),
                ),
            ),
        )

        val result = service.followedSourceBoost(userId, "Energy")

        assertEquals(0.0, result.first)
        assertNull(result.second)
    }

    @Test
    fun `active validated sources still boost promotion`() {
        whenever(sources.findByUserId(userId)).thenReturn(
            listOf(
                SourceEntity(
                    userId = userId,
                    label = "Reuters",
                    key = "reuters",
                    host = "reuters.com",
                    validated = true,
                ),
            ),
        )

        val result = service.followedSourceBoost(userId, null)

        assertEquals(0.1, result.first)
        assertEquals("followed source", result.second)
    }
}
