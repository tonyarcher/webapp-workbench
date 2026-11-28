package timesupapi.interests

import org.junit.jupiter.api.Test
import org.junit.jupiter.api.extension.ExtendWith
import org.mockito.Mock
import org.mockito.junit.jupiter.MockitoExtension
import org.mockito.kotlin.whenever
import timesupapi.platform.IdentityUser
import java.util.UUID
import kotlin.test.assertEquals

@ExtendWith(MockitoExtension::class)
class InterestSourceControllerTest {
    @Mock
    lateinit var user: IdentityUser

    @Mock
    lateinit var service: InterestService

    @Test
    fun `lists full source profiles separately from interests`() {
        val userId = UUID.randomUUID()
        val feedId = UUID.randomUUID()
        whenever(user.id).thenReturn(userId)
        whenever(service.sources(userId)).thenReturn(
            listOf(
                SourceEntity(id = UUID.randomUUID(), userId = userId, label = "Reuters", key = "reuters"),
                linkedSource(userId, feedId),
            ),
        )

        val rows = InterestSourceController(user, service).list()

        assertEquals(2, rows.size)
        assertEquals("Reuters", rows[0].label)
        assertEquals(null, rows[0].host)
        assertEquals(null, rows[0].feedId)
        assertEquals("bbc.com", rows[1].host)
        assertEquals(feedId.toString(), rows[1].feedId)
        assertEquals(true, rows[1].validated)
    }

    private fun linkedSource(userId: UUID, feedId: UUID) = SourceEntity(
        id = UUID.randomUUID(),
        userId = userId,
        label = "BBC",
        key = "bbc",
        host = "bbc.com",
        feedId = feedId,
        resolved = true,
        validated = true,
        confidence = 0.9,
    )
}
