package siloapi.interests

import org.junit.jupiter.api.Test
import org.mockito.kotlin.any
import org.mockito.kotlin.mock
import org.mockito.kotlin.never
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import java.time.Instant
import java.util.UUID
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNull
import kotlin.test.assertTrue

class InterestContextServiceTest {
    private val nodes: InterestNodeRepo = mock()
    private val signals: InterestSignalRepo = mock()
    private val mutes: InterestMuteRepo = mock()
    private val refs: SourceRefRepo = mock()
    private val contexts: InterestContextRepo = mock()
    private val service = InterestContextService(nodes, signals, mutes, refs, contexts)
    private val userId = UUID.fromString("11111111-1111-1111-1111-111111111111")

    @Test
    fun `context for a user without rows is empty and has no builtAt`() {
        whenever(contexts.findById(userId)).thenReturn(java.util.Optional.empty())
        whenever(nodes.findByUserIdOrderByWeightDesc(userId)).thenReturn(emptyList())
        whenever(mutes.findByUserId(userId)).thenReturn(emptyList())
        whenever(refs.findByUserIdOrderByPublishedAtDesc(userId)).thenReturn(emptyList())

        val context = service.contextFor(userId)

        assertEquals(userId, context.userId)
        assertNull(context.builtAt)
        assertTrue(context.interests.isEmpty())
        assertTrue(context.sourceRefs.isEmpty())
    }

    @Test
    fun `replace clears prior rows and stores only soft references`() {
        stubContextRows()

        val context = service.replace(userId, sampleInput())

        verify(nodes).deleteByUserId(userId)
        verify(mutes).deleteByUserId(userId)
        verify(refs).deleteByUserId(userId)
        verify(signals).saveAll(any<Iterable<InterestSignalEntity>>())
        assertEquals(Instant.parse("2026-12-13T12:00:00Z"), context.builtAt)
        assertEquals(1, context.interests.size)
        assertEquals("lemmy_post", context.sourceRefs.single().sourceKind)
    }

    @Test
    fun `upserts one aggregate signal per key and drops stale keys`() {
        stubContextMeta()
        whenever(nodes.findByUserIdOrderByWeightDesc(userId)).thenReturn(emptyList())
        whenever(mutes.findByUserId(userId)).thenReturn(emptyList())
        whenever(refs.findByUserIdOrderByPublishedAtDesc(userId)).thenReturn(emptyList())
        stubExistingSignals()

        service.replace(
            userId,
            InterestContextInput(interests = listOf(InterestInput(kind = "TOPIC", key = "energy", label = "Energy"))),
        )

        assertSavedSignals("energy", 3)
        assertDeletedSignalKeys(listOf("old"))
    }

    private fun stubExistingSignals() {
        whenever(signals.findByUserId(userId)).thenReturn(
            listOf(
                InterestSignalEntity(
                    userId = userId,
                    kind = "TOPIC",
                    key = "energy",
                    actionCount = 2,
                    lastAction = "snapshot",
                ),
                InterestSignalEntity(
                    userId = userId,
                    kind = "TOPIC",
                    key = "old",
                    actionCount = 1,
                    lastAction = "snapshot",
                ),
            ),
        )
    }

    private fun assertSavedSignals(key: String, actionCount: Int) {
        val saveCaptor = org.mockito.kotlin.argumentCaptor<Iterable<InterestSignalEntity>>()
        verify(signals).saveAll(saveCaptor.capture())
        val saved = saveCaptor.firstValue.toList()
        assertEquals(1, saved.size)
        assertEquals(key, saved[0].key)
        assertEquals(actionCount, saved[0].actionCount)
    }

    private fun assertDeletedSignalKeys(keys: List<String>) {
        val deleteCaptor = org.mockito.kotlin.argumentCaptor<Iterable<InterestSignalEntity>>()
        verify(signals).deleteAll(deleteCaptor.capture())
        assertEquals(keys, deleteCaptor.firstValue.toList().map { it.key })
    }

    private fun sampleInput(): InterestContextInput = InterestContextInput(
        userId = userId.toString(),
        builtAt = Instant.parse("2026-12-13T12:00:00Z"),
        interests = listOf(InterestInput(kind = "TOPIC", key = "energy", label = "Energy", weight = 2.5)),
        mutedKeys = listOf("sports"),
        sourceRefs = listOf(
            SourceRefInput(sourceKind = "lemmy_post", sourceId = "https://lemmy.example/post/1", title = "Post"),
        ),
    )

    private fun stubContextRows() {
        stubContextMeta()
        stubContextRowsData()
    }

    private fun stubContextMeta() {
        val builtAt = Instant.parse("2026-12-13T12:00:00Z")
        whenever(contexts.findById(userId)).thenReturn(
            java.util.Optional.of(InterestContextEntity(userId = userId, builtAt = builtAt)),
        )
    }

    private fun stubContextRowsData() {
        whenever(nodes.findByUserIdOrderByWeightDesc(userId)).thenReturn(
            listOf(InterestNodeEntity(userId = userId, kind = "TOPIC", key = "energy", label = "Energy", weight = 2.5)),
        )
        whenever(
            mutes.findByUserId(userId),
        ).thenReturn(listOf(InterestMuteEntity(userId = userId, mutedKey = "sports")))
        whenever(refs.findByUserIdOrderByPublishedAtDesc(userId)).thenReturn(
            listOf(
                SourceRefEntity(
                    userId = userId,
                    sourceKind = "lemmy_post",
                    sourceId = "https://lemmy.example/post/1",
                    title = "Post",
                ),
            ),
        )
    }

    @Test
    fun `recordFeedback updates aggregates only and never touches nodes or mutes`() {
        whenever(
            signals.findById(InterestSignalId(userId = userId, kind = "topic", key = "climate")),
        ).thenReturn(java.util.Optional.empty())
        service.recordFeedback(userId, InterestFeedbackInput(kind = "topic", key = "climate", action = "more"))
        verify(signals).save(any<InterestSignalEntity>())
        verify(nodes, org.mockito.kotlin.never()).deleteByUserId(any<UUID>())
        verify(mutes, org.mockito.kotlin.never()).deleteByUserId(any<UUID>())
        verify(refs, org.mockito.kotlin.never()).deleteByUserId(any<UUID>())
    }

    @Test
    fun `delete removes all per-user rows and is idempotent`() {
        service.delete(userId)
        service.delete(userId)
        org.mockito.kotlin.verify(nodes, org.mockito.kotlin.times(2)).deleteByUserId(userId)
        org.mockito.kotlin.verify(signals, org.mockito.kotlin.times(2)).deleteByUserId(userId)
        org.mockito.kotlin.verify(mutes, org.mockito.kotlin.times(2)).deleteByUserId(userId)
        org.mockito.kotlin.verify(refs, org.mockito.kotlin.times(2)).deleteByUserId(userId)
        org.mockito.kotlin.verify(contexts, org.mockito.kotlin.times(2)).deleteById(userId)
    }

    @Test
    fun `replace rejects a body user that does not match the path user`() {
        val input = InterestContextInput(userId = "22222222-2222-2222-2222-222222222222")

        assertFailsWith<siloapi.web.ApiException> { service.replace(userId, input) }
        verify(nodes, never()).deleteByUserId(any<UUID>())
    }

    @Test
    fun `replace rejects duplicate interests before deleting prior rows`() {
        val duplicate = InterestInput(kind = "TOPIC", key = "energy", label = "Energy")
        val input =
            InterestContextInput(
                userId = userId.toString(),
                interests = listOf(duplicate, duplicate.copy(label = "Other")),
            )

        assertFailsWith<siloapi.web.ApiException> { service.replace(userId, input) }
        verify(nodes, never()).deleteByUserId(any<UUID>())
    }

    @Test
    fun `replace rejects blank interest kind key and nonfinite weight before deleting rows`() {
        val blankKind = InterestContextInput(interests = listOf(InterestInput(kind = "", key = "energy")))
        val blankKey = InterestContextInput(interests = listOf(InterestInput(kind = "TOPIC", key = "")))
        val badWeight =
            InterestContextInput(interests = listOf(InterestInput(kind = "TOPIC", key = "energy", weight = Double.NaN)))
        assertFailsWith<siloapi.web.ApiException> { service.replace(userId, blankKind) }
        assertFailsWith<siloapi.web.ApiException> { service.replace(userId, blankKey) }
        assertFailsWith<siloapi.web.ApiException> { service.replace(userId, badWeight) }
        verify(nodes, never()).deleteByUserId(any<UUID>())
    }

    @Test
    fun `replace rejects blank source kind id and nonfinite score before deleting rows`() {
        val blankKind =
            InterestContextInput(sourceRefs = listOf(SourceRefInput(sourceKind = "", sourceId = "article-1")))
        val blankId =
            InterestContextInput(sourceRefs = listOf(SourceRefInput(sourceKind = "timesup_article", sourceId = "")))
        val badScore =
            InterestContextInput(
                sourceRefs = listOf(
                    SourceRefInput(
                        sourceKind = "timesup_article",
                        sourceId = "article-1",
                        score = Double.POSITIVE_INFINITY,
                    ),
                ),
            )
        assertFailsWith<siloapi.web.ApiException> { service.replace(userId, blankKind) }
        assertFailsWith<siloapi.web.ApiException> { service.replace(userId, blankId) }
        assertFailsWith<siloapi.web.ApiException> { service.replace(userId, badScore) }
        verify(refs, never()).deleteByUserId(any<UUID>())
    }

    @Test
    fun `replace accepts a blank body user id`() {
        val input = InterestContextInput(userId = " ", interests = emptyList())
        val savedContext = InterestContextEntity(userId = userId, builtAt = Instant.parse("2026-12-13T12:00:00Z"))
        whenever(contexts.save(any<InterestContextEntity>())).thenAnswer { savedContext }
        whenever(contexts.findById(userId)).thenReturn(java.util.Optional.of(savedContext))
        whenever(nodes.findByUserIdOrderByWeightDesc(userId)).thenReturn(emptyList())
        whenever(mutes.findByUserId(userId)).thenReturn(emptyList())
        whenever(refs.findByUserIdOrderByPublishedAtDesc(userId)).thenReturn(emptyList())

        val context = service.replace(userId, input)

        assertEquals(userId, context.userId)
        assertTrue(context.builtAt != null)
    }

    @Test
    fun `replace rejects duplicate source refs and overlong fields before deleting rows`() {
        val ref = SourceRefInput(sourceKind = "timesup_article", sourceId = "article-1", interestKey = "energy")
        val duplicate = InterestContextInput(sourceRefs = listOf(ref, ref.copy(title = "Duplicate")))
        val overlong = InterestContextInput(sourceRefs = listOf(ref.copy(sourceId = "x".repeat(513))))

        assertFailsWith<siloapi.web.ApiException> { service.replace(userId, duplicate) }
        assertFailsWith<siloapi.web.ApiException> { service.replace(userId, overlong) }
        verify(refs, never()).deleteByUserId(any<UUID>())
    }

    @Test
    fun `replace rejects overlong interest fields before deleting rows`() {
        val longKind = InterestContextInput(interests = listOf(InterestInput(kind = "k".repeat(33), key = "energy")))
        val longKey = InterestContextInput(interests = listOf(InterestInput(kind = "TOPIC", key = "k".repeat(256))))
        val longLabel =
            InterestContextInput(
                interests = listOf(InterestInput(kind = "TOPIC", key = "energy", label = "l".repeat(256))),
            )
        val longOrigin =
            InterestContextInput(
                interests = listOf(InterestInput(kind = "TOPIC", key = "energy", origin = "o".repeat(65))),
            )
        assertFailsWith<siloapi.web.ApiException> { service.replace(userId, longKind) }
        assertFailsWith<siloapi.web.ApiException> { service.replace(userId, longKey) }
        assertFailsWith<siloapi.web.ApiException> { service.replace(userId, longLabel) }
        assertFailsWith<siloapi.web.ApiException> { service.replace(userId, longOrigin) }
        verify(nodes, never()).deleteByUserId(any<UUID>())
    }

    @Test
    fun `replace rejects overlong source ref fields before deleting rows`() {
        assertFailsWith<siloapi.web.ApiException> { service.replace(userId, overlongSourceKindInput()) }
        assertFailsWith<siloapi.web.ApiException> { service.replace(userId, overlongSourceReasonInput()) }
        assertFailsWith<siloapi.web.ApiException> { service.replace(userId, overlongSourceInterestKeyInput()) }
        assertFailsWith<siloapi.web.ApiException> { service.replace(userId, overlongSourceTitleInput()) }
        assertFailsWith<siloapi.web.ApiException> { service.replace(userId, overlongSourceUrlInput()) }
        verify(refs, never()).deleteByUserId(any<UUID>())
    }

    private fun overlongSourceKindInput(): InterestContextInput =
        InterestContextInput(sourceRefs = listOf(SourceRefInput(sourceKind = "k".repeat(65), sourceId = "article-1")))

    private fun overlongSourceReasonInput(): InterestContextInput = InterestContextInput(
        sourceRefs = listOf(
            SourceRefInput(sourceKind = "timesup_article", sourceId = "article-1", reason = "r".repeat(513)),
        ),
    )

    private fun overlongSourceInterestKeyInput(): InterestContextInput = InterestContextInput(
        sourceRefs = listOf(
            SourceRefInput(sourceKind = "timesup_article", sourceId = "article-1", interestKey = "k".repeat(256)),
        ),
    )

    private fun overlongSourceTitleInput(): InterestContextInput = InterestContextInput(
        sourceRefs = listOf(
            SourceRefInput(sourceKind = "timesup_article", sourceId = "article-1", title = "t".repeat(513)),
        ),
    )

    private fun overlongSourceUrlInput(): InterestContextInput = InterestContextInput(
        sourceRefs = listOf(
            SourceRefInput(
                sourceKind = "timesup_article",
                sourceId = "article-1",
                url = "https://example.test/" + "u".repeat(2048),
            ),
        ),
    )

    @Test
    fun `replace rejects snapshots over per-user caps before deleting rows`() {
        val tooManyInterests = InterestContextInput(
            interests = (1..501).map { i -> InterestInput(kind = "TOPIC", key = "k$i", label = "K$i") },
        )
        val tooManyMutes = InterestContextInput(mutedKeys = (1..501).map { "m$it" })
        val tooManyRefs = InterestContextInput(
            sourceRefs = (1..201).map { i -> SourceRefInput(sourceKind = "timesup_article", sourceId = "a$i") },
        )
        assertFailsWith<siloapi.web.ApiException> { service.replace(userId, tooManyInterests) }
        assertFailsWith<siloapi.web.ApiException> { service.replace(userId, tooManyMutes) }
        assertFailsWith<siloapi.web.ApiException> { service.replace(userId, tooManyRefs) }
        verify(nodes, never()).deleteByUserId(any<UUID>())
    }

    @Test
    fun `replace rejects oversized snapshots before deleting rows`() {
        val oversized = InterestContextInput(
            sourceRefs = (1..200).map { i ->
                SourceRefInput(
                    sourceKind = "timesup_article",
                    sourceId = "article-$i-" + "x".repeat(480),
                    title = "t".repeat(512),
                    url = "https://example.test/" + "u".repeat(2000),
                    reason = "r".repeat(512),
                    interestKey = "k".repeat(255),
                )
            },
        )
        assertFailsWith<siloapi.web.ApiException> { service.replace(userId, oversized) }
        verify(nodes, never()).deleteByUserId(any<UUID>())
    }

    @Test
    fun `max valid snapshot is accepted and stays under the documented byte budget`() {
        val maxInput = maxSnapshotInput()
        val bytes = com.fasterxml.jackson.databind.ObjectMapper().findAndRegisterModules().writeValueAsBytes(maxInput)
        assertTrue(bytes.size <= MAX_SNAPSHOT_BYTES)

        stubReplaceReads()
        val context = service.replace(userId, maxInput)

        assertEquals(userId, context.userId)
    }

    private fun maxSnapshotInput(): InterestContextInput = InterestContextInput(
        interests = (1..MAX_INTERESTS).map { i ->
            InterestInput(kind = "TOPIC", key = "key-$i", label = "Label $i", origin = "import")
        },
        mutedKeys = (1..MAX_MUTED_KEYS).map { "mute-$it" },
        sourceRefs = (1..MAX_SOURCE_REFS).map { i ->
            SourceRefInput(
                sourceKind = "timesup_article",
                sourceId = "article-$i",
                url = "https://example.test/" + "p".repeat(64),
                title = "Title $i",
                reason = "matched interest: key-$i",
                interestKey = "key-$i",
            )
        },
    )

    private fun stubReplaceReads() {
        whenever(contexts.save(any<InterestContextEntity>())).thenAnswer { invocation ->
            invocation.getArgument<InterestContextEntity>(0)
        }
        stubContextMeta()
        whenever(nodes.findByUserIdOrderByWeightDesc(userId)).thenReturn(emptyList())
        whenever(mutes.findByUserId(userId)).thenReturn(emptyList())
        whenever(refs.findByUserIdOrderByPublishedAtDesc(userId)).thenReturn(emptyList())
    }
}
