package timesupapi.policy

import org.mockito.kotlin.any
import org.mockito.kotlin.argumentCaptor
import org.mockito.kotlin.mock
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import org.springframework.data.domain.Pageable
import java.util.UUID
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class AuditServiceTest {
    private val repo: ConnectorAuditRepo = mock()
    private val service = AuditService(repo)
    private val userId: UUID = UUID.randomUUID()

    @Test
    fun recordTruncatesDetail() {
        service.record(userId, "follow.rss", "x".repeat(500))
        val captor = argumentCaptor<ConnectorAuditEntity>()
        verify(repo).save(captor.capture())
        assertEquals(200, captor.firstValue.detail.length)
        assertEquals("follow.rss", captor.firstValue.action)
    }

    @Test
    fun listBoundsLimitAndMaps() {
        val row =
            ConnectorAuditEntity(id = UUID.randomUUID(), userId = userId, action = "follow.rss", detail = "example.com")
        whenever(repo.findByUserIdOrderByCreatedAtDesc(any(), any<Pageable>())).thenReturn(listOf(row))
        val captor = argumentCaptor<Pageable>()
        service.list(userId, 5_000)
        verify(repo).findByUserIdOrderByCreatedAtDesc(any(), captor.capture())
        assertEquals(100, captor.firstValue.pageSize)
        val listed = service.list(userId, 5)
        assertEquals("follow.rss", listed.first().action)
        val captor2 = argumentCaptor<Pageable>()
        service.list(userId, -3)
        verify(repo, org.mockito.kotlin.times(3)).findByUserIdOrderByCreatedAtDesc(any(), captor2.capture())
        assertEquals(1, captor2.allValues.last().pageSize)
        assertEquals("follow.rss", listed.first().action)
        assertTrue(listed.first().id.isNotBlank())
    }
}
