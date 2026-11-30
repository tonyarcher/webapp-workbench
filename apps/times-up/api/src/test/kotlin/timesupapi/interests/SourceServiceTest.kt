package timesupapi.interests

import org.junit.jupiter.api.Test
import org.junit.jupiter.api.extension.ExtendWith
import org.mockito.Mock
import org.mockito.junit.jupiter.MockitoExtension
import org.mockito.kotlin.any
import org.mockito.kotlin.never
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import java.time.Clock
import java.time.Instant
import java.time.ZoneOffset
import java.util.UUID
import kotlin.test.assertEquals
import kotlin.test.assertNull

@ExtendWith(MockitoExtension::class)
class SourceServiceTest {
    @Mock
    lateinit var repo: SourceRepo

    private val userId = UUID.randomUUID()
    private val sourceId = UUID.randomUUID()
    private val now = Instant.parse("2026-11-28T12:00:00Z")

    private fun service(): SourceService = SourceService(repo).also {
        it.clock = Clock.fixed(now, ZoneOffset.UTC)
    }

    @Test
    fun `skip records a bounded reason and timestamp`() {
        val source = source()
        whenever(repo.findByUserIdAndId(userId, sourceId)).thenReturn(source)
        whenever(repo.save(any<SourceEntity>())).thenAnswer { it.getArgument(0) }

        service().skip(userId, sourceId, "  " + "x".repeat(300) + "  ")

        assertEquals(now, source.skippedAt)
        assertEquals(255, source.skipReason?.length)
        verify(repo).save(source)
    }

    @Test
    fun `blank skip reason and missing source do not write`() {
        assertNull(service().skip(userId, sourceId, " "))
        assertNull(service().skip(userId, sourceId, "not relevant"))
        verify(repo, never()).save(any<SourceEntity>())
    }

    @Test
    fun `linking a feed clears an earlier skip`() {
        val source = source().apply {
            skippedAt = now.minusSeconds(60)
            skipReason = "old candidate"
            nextAttemptAt = now.plusSeconds(60)
        }
        whenever(repo.findByUserIdAndId(userId, sourceId)).thenReturn(source)
        whenever(repo.save(any<SourceEntity>())).thenAnswer { it.getArgument(0) }
        val feedId = UUID.randomUUID()

        service().linkFeed(userId, sourceId, feedId, "reuters.com", 0.9)

        assertEquals(feedId, source.feedId)
        assertEquals(true, source.validated)
        assertNull(source.skippedAt)
        assertNull(source.skipReason)
        assertNull(source.nextAttemptAt)
        verify(repo).save(source)
    }

    @Test
    fun `validated source lists exclude skipped candidates`() {
        val active = source().apply { validated = true }
        val skipped = source().apply {
            validated = true
            skippedAt = now
        }
        whenever(repo.findByUserId(userId)).thenReturn(listOf(active, skipped))

        assertEquals(listOf(active), service().validated(userId))
        verify(repo, never()).save(any<SourceEntity>())
    }

    private fun source() = SourceEntity(id = sourceId, userId = userId, label = "Reuters", key = "reuters")
}
