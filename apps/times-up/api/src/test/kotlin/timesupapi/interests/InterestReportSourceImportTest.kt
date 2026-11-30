package timesupapi.interests

import org.junit.jupiter.api.Test
import org.junit.jupiter.api.extension.ExtendWith
import org.mockito.Mock
import org.mockito.junit.jupiter.MockitoExtension
import org.mockito.kotlin.any
import org.mockito.kotlin.argumentCaptor
import org.mockito.kotlin.never
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import timesupapi.feeds.FeedRepo
import java.time.Clock
import java.time.Instant
import java.time.ZoneOffset
import java.util.UUID
import kotlin.test.assertEquals
import kotlin.test.assertNull

@ExtendWith(MockitoExtension::class)
class InterestReportSourceImportTest {
    @Mock
    lateinit var interests: InterestRepo

    @Mock
    lateinit var sources: SourceRepo

    @Mock
    lateinit var feeds: FeedRepo

    @Mock
    lateinit var approval: ApprovalService

    private val userId = UUID.randomUUID()
    private val now = Instant.parse("2026-11-28T12:00:00Z")

    private fun service(): InterestReportService = InterestReportService(interests, sources, feeds, approval).also {
        it.clock = Clock.fixed(now, ZoneOffset.UTC)
    }

    @Test
    fun `source skip dispositions round-trip`() {
        whenever(sources.findByUserIdAndKey(userId, "reuters")).thenReturn(null)
        whenever(sources.save(any<SourceEntity>())).thenAnswer { it.getArgument(0) }

        val result = service().import(userId, skippedSourceReport())

        assertEquals(1, result.imported)
        verify(interests, never()).save(any<InterestEntity>())
        val saved = argumentCaptor<SourceEntity>()
        verify(sources).save(saved.capture())
        assertEquals(Instant.ofEpochMilli(2), saved.firstValue.skippedAt)
        assertEquals("not relevant", saved.firstValue.skipReason)
    }

    @Test
    fun `pending source candidates import without creating an interest`() {
        whenever(sources.findByUserIdAndKey(userId, "reuters")).thenReturn(null)
        whenever(sources.save(any<SourceEntity>())).thenAnswer { it.getArgument(0) }

        val result = service().import(userId, pendingSourceReport())

        assertEquals(1, result.imported)
        verify(interests, never()).save(any<InterestEntity>())
    }

    @Test
    fun `a newer local source skip is not overwritten by a pending report`() {
        val source = SourceEntity(
            userId = userId,
            label = "Reuters",
            key = "reuters",
            skippedAt = now,
            skipReason = "local choice",
        )
        whenever(sources.findByUserIdAndKey(userId, "reuters")).thenReturn(source)

        val result = service().import(userId, pendingSourceReport())

        assertEquals("local source disposition", result.conflicts.single().reason)
        verify(sources, never()).save(any<SourceEntity>())
    }

    @Test
    fun `explicit overwrite clears a conflicting local source skip`() {
        val source = SourceEntity(
            userId = userId,
            label = "Reuters",
            key = "reuters",
            skippedAt = now,
            skipReason = "local choice",
        )
        whenever(sources.findByUserIdAndKey(userId, "reuters")).thenReturn(source)
        whenever(sources.save(any<SourceEntity>())).thenAnswer { it.getArgument(0) }

        service().import(userId, pendingSourceReport(), overwriteConflicts = true)

        assertNull(source.skippedAt)
        assertNull(source.skipReason)
        verify(sources).save(source)
    }

    @Test
    fun `a local approved source is not re-skipped by an older report`() {
        val source = source(UUID.randomUUID())
        whenever(sources.findByUserIdAndKey(userId, "reuters")).thenReturn(source)

        val result = service().import(userId, skippedSourceReport())

        assertEquals("local source disposition", result.conflicts.single().reason)
        verify(sources, never()).save(any<SourceEntity>())
    }

    private fun skippedSourceReport() = InterestImportReport(
        generatedAt = 1,
        rows = listOf(
            InterestReportRow(
                "SOURCE",
                "Reuters",
                "reuters",
                "skipped",
                "candidate",
                0.0,
                "reuters.com",
                null,
                skippedAt = 2,
                skipReason = "not relevant",
            ),
        ),
    )

    private fun pendingSourceReport() = InterestImportReport(
        generatedAt = 1,
        rows = listOf(
            skippedSourceReport().rows.single().copy(decision = "pending", skippedAt = null, skipReason = null),
        ),
    )

    private fun source(feedId: UUID) = SourceEntity(
        userId = userId,
        label = "Reuters",
        key = "reuters",
        host = "reuters.com",
        feedId = feedId,
    )
}
