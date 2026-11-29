package timesupapi.interests

import org.junit.jupiter.api.Test
import org.junit.jupiter.api.extension.ExtendWith
import org.mockito.Mock
import org.mockito.junit.jupiter.MockitoExtension
import org.mockito.kotlin.any
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import java.time.Clock
import java.time.Instant
import java.time.ZoneOffset
import java.util.UUID
import kotlin.test.assertEquals

@ExtendWith(MockitoExtension::class)
class InterestActionLogServiceTest {
    @Mock
    lateinit var repo: InterestActionLogRepo

    private val userId = UUID.randomUUID()
    private val now = Instant.parse("2026-11-28T12:00:00Z")

    @Test
    fun `records only redacted counters and a timestamp`() {
        whenever(repo.save(any<InterestActionLogEntity>())).thenAnswer { it.getArgument(0) }
        val service = InterestActionLogService(repo).also { it.clock = Clock.fixed(now, ZoneOffset.UTC) }

        service.record(userId, "promotion", 3, 10, -5)

        val row = org.mockito.kotlin.argumentCaptor<InterestActionLogEntity>()
        verify(repo).save(row.capture())
        assertEquals(userId, row.firstValue.userId)
        assertEquals("promotion", row.firstValue.kind)
        assertEquals(3, row.firstValue.processed)
        assertEquals(10, row.firstValue.total)
        assertEquals(0L, row.firstValue.durationMs)
        assertEquals(now, row.firstValue.createdAt)
    }

    @Test
    fun `recent results are bounded`() {
        val rows = (1..60).map { InterestActionLogEntity(userId = userId) }
        whenever(repo.findTop50ByUserIdOrderByCreatedAtDesc(userId)).thenReturn(rows.take(50))

        val result = InterestActionLogService(repo).recent(userId, 10)

        assertEquals(10, result.size)
        assertEquals(0, InterestActionLogService(repo).recent(userId, -1).size)
    }
}
