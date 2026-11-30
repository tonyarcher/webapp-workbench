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
import org.mockito.kotlin.times
import org.mockito.kotlin.verify
import org.mockito.kotlin.verifyNoInteractions
import org.mockito.kotlin.whenever
import timesupapi.feeds.FeedEntity
import timesupapi.feeds.FeedRepo
import timesupapi.platform.ApiException
import java.time.Clock
import java.time.Instant
import java.time.ZoneOffset
import java.util.UUID
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

private const val TEST_FEED_URL = "https://reuters.com/feed"
private const val MAX_REPORT_ROWS = 5_000

@ExtendWith(MockitoExtension::class)
class InterestReportServiceTest {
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
    fun `report includes decisions reasons source dispositions and feedback state`() {
        val feedId = UUID.randomUUID()
        stubReportRows(feedId)

        val report = service().report(userId)

        assertEquals(now.toEpochMilli(), report.generatedAt)
        assertEquals(listOf("energy", "reuters"), report.rows.map { it.key })
        assertEquals("accepted", report.rows[0].decision)
        assertEquals("disabled", report.rows[1].decision)
        assertEquals("manual", report.rows[1].reason)
        assertEquals("reuters.com", report.rows[1].host)
        assertEquals(TEST_FEED_URL, report.rows[1].feedUrl)
        assertEquals(now.toEpochMilli(), report.rows[1].editedAt)
        assertEquals(now.minusSeconds(60).toEpochMilli(), report.rows[1].lastHitAt)
        assertEquals(now.minusSeconds(30).toEpochMilli(), report.rows[1].skippedAt)
        assertEquals("not relevant", report.rows[1].skipReason)
    }

    @Test
    fun `report includes source candidates without inventing interests`() {
        whenever(interests.findByUserIdOrderByWeightDesc(userId)).thenReturn(emptyList())
        val pending =
            SourceEntity(userId = userId, label = "Candidate", key = "candidate", host = "candidate.example.com")
        val skipped = SourceEntity(
            userId = userId,
            label = "Skipped",
            key = "skipped",
            skippedAt = now,
            skipReason = "not relevant",
        )
        whenever(sources.findByUserId(userId)).thenReturn(listOf(pending, skipped))

        val report = service().report(userId)
        val decisions = report.rows.associate { it.key to it.decision }

        assertEquals("pending", decisions["candidate"])
        assertEquals("skipped", decisions["skipped"])
        assertTrue(report.rows.all { it.reason == "candidate" && it.weight == 0.0 })
    }

    @Test
    fun `text report matches a portable golden and escapes control characters`() {
        assertEquals(goldenText(), service().text(goldenReport()))
        val control = """A	B
C\D"""
        assertEquals(control, InterestReportSupport.uncell(InterestReportSupport.cell(control)))
        assertEquals("\\t", InterestReportSupport.uncell(InterestReportSupport.cell("\\t")))
    }

    @Test
    fun `report import round-trips accepted interests and approved source feeds`() {
        val feedId = UUID.randomUUID()
        stubInterestSave()
        stubSourceSave()
        stubApproval(feedId)

        val result = service().import(userId, sampleReport())

        assertEquals(2, result.imported)
        assertTrue(result.conflicts.isEmpty())
        val saved = argumentCaptor<InterestEntity>()
        verify(interests, times(2)).save(saved.capture())
        assertEquals(2.0, saved.firstValue.weight)
        assertEquals("import", saved.firstValue.origin)
        assertEquals(true, saved.firstValue.enabled)
        assertEquals(feedId, saved.secondValue.feedId)
        verify(approval).approve(eq(userId), any(), eq(TEST_FEED_URL), eq("Reuters"), eq("approve"))
    }

    @Test
    fun `import normalizes labels and keys and preserves disabled state`() {
        stubInterestSave()
        val report = InterestImportReport(
            generatedAt = 1,
            rows = listOf(InterestReportRow("ENTITY", "  Straße   News ", "", "disabled", "report", 99.0)),
        )

        val result = service().import(userId, report)

        assertEquals(1, result.imported)
        val saved = argumentCaptor<InterestEntity>()
        verify(interests).save(saved.capture())
        assertEquals("Straße News", saved.firstValue.label)
        assertEquals("strasse news", saved.firstValue.key)
        assertEquals(10.0, saved.firstValue.weight)
        assertEquals(false, saved.firstValue.enabled)
    }

    @Test
    fun `missing source metadata keeps existing host and feed`() {
        val feedId = UUID.randomUUID()
        val interest = InterestEntity(userId = userId, kind = "SOURCE", label = "Old", key = "reuters", feedId = feedId)
        val source = source(feedId)
        whenever(interests.findByUserIdAndKindAndKey(userId, "SOURCE", "reuters")).thenReturn(interest)
        whenever(sources.findByUserIdAndKey(userId, "reuters")).thenReturn(source)
        stubInterestSave()
        whenever(sources.save(any<SourceEntity>())).thenAnswer { it.getArgument(0) }
        val report = InterestImportReport(
            generatedAt = 1,
            rows = listOf(InterestReportRow("SOURCE", "Reuters", "reuters", "accepted", "report", 1.0)),
        )

        service().import(userId, report)

        assertEquals("reuters.com", source.host)
        assertEquals(feedId, source.feedId)
        assertEquals(feedId, interest.feedId)
        verify(approval, never()).approve(any(), any(), any(), any(), any())
    }

    @Test
    fun `an already linked global feed does not create another approval`() {
        val feedId = UUID.randomUUID()
        val source = source(feedId)
        whenever(sources.findByUserIdAndKey(userId, "reuters")).thenReturn(source)
        whenever(feeds.findByXmlUrl(TEST_FEED_URL)).thenReturn(FeedEntity(id = feedId, xmlUrl = TEST_FEED_URL))
        stubInterestSave()
        whenever(sources.save(any<SourceEntity>())).thenAnswer { it.getArgument(0) }

        service().import(userId, sampleReport())

        assertEquals(feedId, source.feedId)
        assertEquals(true, source.validated)
        verify(sources, times(1)).save(any<SourceEntity>())
        verify(approval, never()).approve(any(), any(), any(), any(), any())
    }

    @Test
    fun `manual edits produce a visible conflict and are not overwritten`() {
        val existing = InterestEntity(
            userId = userId,
            kind = "TOPIC",
            label = "Local",
            key = "energy",
            weight = 3.0,
            editedAt = now,
        )
        whenever(interests.findByUserIdAndKindAndKey(userId, "TOPIC", "energy")).thenReturn(existing)

        val result = service().import(userId, topicReport())

        assertEquals(0, result.imported)
        assertEquals("local edits", result.conflicts.single().reason)
        assertEquals("Local", existing.label)
        verify(interests, never()).save(any<InterestEntity>())
    }

    @Test
    fun `explicit overwrite applies a conflicting report row`() {
        val existing = InterestEntity(
            userId = userId,
            kind = "TOPIC",
            label = "Local",
            key = "energy",
            editedAt = now,
            lastHitAt = now,
        )
        whenever(interests.findByUserIdAndKindAndKey(userId, "TOPIC", "energy")).thenReturn(existing)
        stubInterestSave()

        val result = service().import(userId, topicReport(), overwriteConflicts = true)

        assertEquals(1, result.imported)
        assertTrue(result.conflicts.isEmpty())
        assertEquals("Energy", existing.label)
        assertNull(existing.editedAt)
        assertNull(existing.lastHitAt)
    }

    @Test
    fun `newer local feedback also protects a row from silent replacement`() {
        val existing = InterestEntity(
            userId = userId,
            kind = "TOPIC",
            label = "Energy",
            key = "energy",
            weight = 4.0,
            lastHitAt = now,
        )
        whenever(interests.findByUserIdAndKindAndKey(userId, "TOPIC", "energy")).thenReturn(existing)

        val result = service().import(userId, topicReport())

        assertEquals(0, result.imported)
        assertEquals("local feedback", result.conflicts.single().reason)
        verify(interests, never()).save(any<InterestEntity>())
    }

    @Test
    fun `identical manually edited rows re-import without a conflict`() {
        val existing = InterestEntity(
            userId = userId,
            kind = "TOPIC",
            label = "Energy",
            key = "energy",
            weight = 2.0,
            editedAt = now,
        )
        whenever(interests.findByUserIdAndKindAndKey(userId, "TOPIC", "energy")).thenReturn(existing)
        stubInterestSave()

        val report = topicReport()
        val row = report.rows.single().copy(editedAt = now.toEpochMilli())
        val result = service().import(userId, report.copy(rows = listOf(row)))

        assertEquals(1, result.imported)
        assertTrue(result.conflicts.isEmpty())
    }

    @Test
    fun `an older report cannot downgrade a manual edit timestamp`() {
        val existing = InterestEntity(
            userId = userId,
            kind = "TOPIC",
            label = "Energy",
            key = "energy",
            weight = 2.0,
            editedAt = now,
        )
        whenever(interests.findByUserIdAndKindAndKey(userId, "TOPIC", "energy")).thenReturn(existing)
        val report = topicReport()
        val row = report.rows.single().copy(editedAt = now.minusSeconds(60).toEpochMilli())

        val result = service().import(userId, report.copy(rows = listOf(row)))

        assertEquals("local edits", result.conflicts.single().reason)
        assertEquals(now, existing.editedAt)
        verify(interests, never()).save(any<InterestEntity>())
    }

    @Test
    fun `re-import uses the normalized kind and key fingerprint`() {
        val existing = InterestEntity(userId = userId, kind = "TOPIC", label = "Energy", key = "energy", weight = 2.0)
        whenever(interests.findByUserIdAndKindAndKey(userId, "TOPIC", "energy")).thenReturn(null, existing)
        stubInterestSave()
        val reportService = service()

        assertEquals(1, reportService.import(userId, topicReport()).imported)
        assertEquals(1, reportService.import(userId, topicReport()).imported)

        verify(interests, times(2)).findByUserIdAndKindAndKey(userId, "TOPIC", "energy")
        verify(interests, times(2)).save(any<InterestEntity>())
    }

    @Test
    fun `unsupported report versions write nothing`() {
        assertThrows<ApiException> { service().import(userId, sampleReport().copy(version = 2)) }
        verifyNoInteractions(interests, sources, feeds, approval)
    }

    @Test
    fun `invalid rows are rejected before any write`() {
        val valid = sampleReport().rows.first()
        val invalid = listOf(
            valid.copy(kind = "UNKNOWN"),
            valid.copy(decision = "unknown"),
            valid.copy(decision = "pending"),
            valid.copy(label = " "),
            valid.copy(reason = "x".repeat(33)),
            valid.copy(weight = Double.NaN),
            valid.copy(editedAt = -1),
            valid.copy(lastHitAt = Long.MAX_VALUE),
            valid.copy(skipReason = "x".repeat(256)),
        )
        for (row in invalid) {
            assertThrows<ApiException> {
                service().import(userId, InterestImportReport(generatedAt = 1, rows = listOf(row)))
            }
        }
        verifyNoInteractions(interests, sources, feeds, approval)
    }

    @Test
    fun `duplicate oversized and unsafe source rows are rejected`() {
        val source = sampleReport().rows[1]
        val reports = listOf(
            InterestImportReport(generatedAt = 1, rows = listOf(source, source)),
            InterestImportReport(generatedAt = 1, rows = List(MAX_REPORT_ROWS + 1) { sampleReport().rows.first() }),
            InterestImportReport(generatedAt = 1, rows = listOf(source.copy(feedUrl = "javascript:alert(1)"))),
            InterestImportReport(generatedAt = 1, rows = listOf(source.copy(host = "example.com"))),
            InterestImportReport(generatedAt = 1, rows = listOf(source.copy(host = "reuters.com/path"))),
        )
        for (report in reports) assertThrows<ApiException> { service().import(userId, report) }
        verifyNoInteractions(interests, sources, feeds, approval)
    }

    private fun goldenReport() = InterestImportReport(
        generatedAt = 123,
        rows = listOf(
            InterestReportRow(
                "TOPIC",
                """A	B
C\D""",
                "a b",
                "accepted",
                "manual",
                2.0,
            ),
            InterestReportRow("SOURCE", "Reuters", "reuters", "disabled", "import", 1.0, "reuters.com", TEST_FEED_URL),
        ),
    )

    private fun goldenText() = listOf(
        "version\t1",
        "generatedAt\t123",
        """kind	label	key	decision	reason	weight	host	feedUrl	editedAt	lastHitAt	skippedAt	skipReason""",
        """TOPIC	A\tB\nC\\D	a b	accepted	manual	2.0						""",
        """SOURCE	Reuters	reuters	disabled	import	1.0	reuters.com	""" + TEST_FEED_URL + """				""",
    ).joinToString("\n", postfix = "\n")

    private fun reportInterests(feedId: UUID) = listOf(
        InterestEntity(
            userId = userId,
            kind = "TOPIC",
            label = "Energy",
            key = "energy",
            weight = 2.0,
            origin = "import",
        ),
        InterestEntity(
            userId = userId,
            kind = "SOURCE",
            label = "Reuters",
            key = "reuters",
            origin = "manual",
            feedId = feedId,
            enabled = false,
            editedAt = now,
            lastHitAt = now.minusSeconds(60),
        ),
    )

    private fun stubReportRows(feedId: UUID) {
        whenever(interests.findByUserIdOrderByWeightDesc(userId)).thenReturn(reportInterests(feedId))
        whenever(sources.findByUserId(userId)).thenReturn(
            listOf(
                source(feedId).apply {
                    skippedAt = now.minusSeconds(30)
                    skipReason = "not relevant"
                },
            ),
        )
        whenever(feeds.findAllById(any<Iterable<UUID>>())).thenReturn(
            listOf(FeedEntity(id = feedId, xmlUrl = TEST_FEED_URL)),
        )
    }

    private fun stubInterestSave() {
        whenever(interests.save(any<InterestEntity>())).thenAnswer { it.getArgument(0) }
    }

    private fun stubSourceSave() {
        whenever(sources.save(any<SourceEntity>())).thenAnswer { invocation ->
            invocation.getArgument<SourceEntity>(0).apply { if (id == null) id = UUID.randomUUID() }
        }
    }

    private fun stubApproval(feedId: UUID) {
        whenever(approval.approve(eq(userId), any(), eq(TEST_FEED_URL), any(), eq("approve"))).thenReturn(
            SourceApprovalResult(feedId.toString(), true, UUID.randomUUID().toString(), 1L),
        )
    }

    private fun topicReport() = InterestImportReport(generatedAt = 1, rows = sampleReport().rows.take(1))

    private fun sampleReport() = InterestImportReport(
        generatedAt = 1,
        rows = listOf(
            InterestReportRow("TOPIC", "Energy", "energy", "accepted", "import", 2.0),
            InterestReportRow("SOURCE", "Reuters", "reuters", "accepted", "import", 1.0, "reuters.com", TEST_FEED_URL),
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
