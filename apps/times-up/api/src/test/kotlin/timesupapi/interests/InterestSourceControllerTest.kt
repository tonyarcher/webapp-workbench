package timesupapi.interests

import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import org.junit.jupiter.api.extension.ExtendWith
import org.mockito.Mock
import org.mockito.junit.jupiter.MockitoExtension
import org.mockito.kotlin.any
import org.mockito.kotlin.argumentCaptor
import org.mockito.kotlin.eq
import org.mockito.kotlin.never
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import timesupapi.platform.ApiException
import timesupapi.platform.IdentityUser
import java.time.Instant
import java.util.UUID
import kotlin.test.assertEquals
import kotlin.test.assertTrue

@ExtendWith(MockitoExtension::class)
class InterestSourceControllerTest {
    @Mock
    lateinit var user: IdentityUser

    @Mock
    lateinit var service: InterestService

    @Mock
    lateinit var sources: SourceService

    @Mock
    lateinit var candidates: CandidateService

    @Mock
    lateinit var approval: ApprovalService

    @Mock
    lateinit var picks: SourcePickService

    @Mock
    lateinit var wirePicks: WirePickService

    @Mock
    lateinit var flags: InterestFlagsService

    @Test
    fun `lists full source profiles separately from interests`() {
        val userId = UUID.randomUUID()
        val feedId = UUID.randomUUID()
        whenever(user.id).thenReturn(userId)
        whenever(service.sources(userId)).thenReturn(sourceProfiles(userId, feedId))

        val rows = controller().list()

        assertEquals(2, rows.size)
        assertEquals("Reuters", rows[0].label)
        assertEquals(null, rows[0].host)
        assertEquals(null, rows[0].feedId)
        assertEquals(Instant.parse("2026-11-28T12:00:00Z").toEpochMilli(), rows[0].skippedAt)
        assertEquals("not relevant", rows[0].skipReason)
        assertEquals("bbc.com", rows[1].host)
        assertEquals(feedId.toString(), rows[1].feedId)
        assertEquals(true, rows[1].validated)
    }

    @Test
    fun `candidates are read-only and mark validated source`() {
        val userId = UUID.randomUUID()
        val sourceId = UUID.randomUUID()
        val source = resolvedSource(userId, sourceId)
        whenever(user.id).thenReturn(userId)
        whenever(flags.flags()).thenReturn(InterestFlags(true, true, true, true))
        whenever(sources.get(userId, sourceId)).thenReturn(source)
        whenever(candidates.forSource(source)).thenReturn(candidateResult())

        val result = controller().candidates(sourceId)

        assertEquals(1, result.feeds.size)
        assertEquals("https://reuters.com/feed", result.feeds[0].url)
        val confidence = argumentCaptor<Double>()
        verify(sources).markValidated(eq(userId), eq(sourceId), confidence.capture())
        assertEquals(0.9, confidence.firstValue, 0.0001)
    }

    @Test
    fun `candidates reject unresolved source`() {
        val userId = UUID.randomUUID()
        val sourceId = UUID.randomUUID()
        whenever(user.id).thenReturn(userId)
        whenever(flags.flags()).thenReturn(InterestFlags(true, true, true, true))
        whenever(
            sources.get(userId, sourceId),
        ).thenReturn(SourceEntity(id = sourceId, userId = userId, label = "Reuters", key = "reuters"))
        val controller = controller()

        assertThrows<ApiException> { controller.candidates(sourceId) }
        verify(candidates, never()).forSource(any())
    }

    @Test
    fun `candidates reject missing source`() {
        val userId = UUID.randomUUID()
        val sourceId = UUID.randomUUID()
        whenever(user.id).thenReturn(userId)
        whenever(flags.flags()).thenReturn(InterestFlags(true, true, true, true))
        whenever(sources.get(userId, sourceId)).thenReturn(null)
        val controller = controller()

        assertThrows<ApiException> { controller.candidates(sourceId) }
        verify(candidates, never()).forSource(any())
    }

    @Test
    fun `candidates reject resolved flag without host`() {
        val userId = UUID.randomUUID()
        val sourceId = UUID.randomUUID()
        whenever(user.id).thenReturn(userId)
        whenever(flags.flags()).thenReturn(InterestFlags(true, true, true, true))
        whenever(sources.get(userId, sourceId)).thenReturn(
            SourceEntity(id = sourceId, userId = userId, label = "Reuters", key = "reuters", resolved = true),
        )
        val controller = controller()

        assertThrows<ApiException> { controller.candidates(sourceId) }
        verify(candidates, never()).forSource(any())
    }

    @Test
    fun `empty candidate result does not mark validated`() {
        val userId = UUID.randomUUID()
        val sourceId = UUID.randomUUID()
        val source = resolvedSource(userId, sourceId)
        whenever(user.id).thenReturn(userId)
        whenever(flags.flags()).thenReturn(InterestFlags(true, true, true, true))
        whenever(sources.get(userId, sourceId)).thenReturn(source)
        whenever(candidates.forSource(source)).thenReturn(CandidateResult("Reuters", "reuters.com", emptyList()))

        val result = controller().candidates(sourceId)

        assertTrue(result.feeds.isEmpty())
        verify(sources, never()).markValidated(any(), any(), any())
    }

    @Test
    fun `resolution flag off returns not found`() {
        whenever(flags.flags()).thenReturn(InterestFlags(true, false, true, true))
        val controller = controller()

        assertThrows<ApiException> { controller.candidates(UUID.randomUUID()) }
        verify(sources, never()).get(any(), any())
    }

    @Test
    fun `preview delegates without approving`() {
        val userId = UUID.randomUUID()
        val sourceId = UUID.randomUUID()
        val request = SourceFeedRequest("https://reuters.com/feed", "Reuters")
        whenever(user.id).thenReturn(userId)
        whenever(flags.flags()).thenReturn(InterestFlags(true, true, true, true))
        whenever(approval.preview(userId, sourceId, request.feedUrl, request.title)).thenReturn(
            SourceApprovalPreview(true, request.feedUrl, request.title, "reuters.com", "create", "approve", 600),
        )

        val result = controller().preview(sourceId, request)

        assertEquals("create", result.reason)
        verify(approval, never()).approve(any(), any(), any(), any(), any())
    }

    @Test
    fun `undo delegates to approval service`() {
        val userId = UUID.randomUUID()
        val approvalId = UUID.randomUUID()
        whenever(user.id).thenReturn(userId)
        whenever(flags.flags()).thenReturn(InterestFlags(true, true, true, true))
        whenever(approval.undo(userId, approvalId)).thenReturn(true)

        val result = controller().undo(approvalId)

        assertEquals(true, result["undone"])
    }

    @Test
    fun `approve delegates to explicit approval service`() {
        val userId = UUID.randomUUID()
        val sourceId = UUID.randomUUID()
        val request = SourceApprovalRequest("https://reuters.com/feed", "Reuters", "approve")
        whenever(user.id).thenReturn(userId)
        whenever(flags.flags()).thenReturn(InterestFlags(true, true, true, true))
        whenever(approval.approve(userId, sourceId, request.feedUrl, request.title, request.confirm))
            .thenReturn(SourceApprovalResult("feed", true, "approval", 1L))

        val result = controller().approve(sourceId, request)

        assertEquals("feed", result.feedId)
    }

    private fun controller() = InterestSourceController(
        user,
        service,
        sources,
        candidates,
        approval,
        picks,
        wirePicks,
        flags,
    )

    private fun sourceProfiles(userId: UUID, feedId: UUID) = listOf(
        SourceEntity(
            id = UUID.randomUUID(),
            userId = userId,
            label = "Reuters",
            key = "reuters",
            skippedAt = Instant.parse("2026-11-28T12:00:00Z"),
            skipReason = "not relevant",
        ),
        linkedSource(userId, feedId),
    )

    private fun resolvedSource(userId: UUID, sourceId: UUID) = SourceEntity(
        id = sourceId,
        userId = userId,
        label = "Reuters",
        key = "reuters",
        host = "reuters.com",
        resolved = true,
    )

    private fun candidateResult() = CandidateResult(
        "Reuters",
        "reuters.com",
        listOf(CandidateFeed("Reuters", "reuters.com", "https://reuters.com/feed", "Reuters", "rss", 0.9f)),
    )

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
