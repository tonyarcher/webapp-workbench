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
    fun `report includes decisions reasons hosts and feed urls`() {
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
    }

    @Test
    fun `text report matches a portable golden and escapes control characters`() {
        assertEquals(goldenText(), service().text(goldenReport()))
        assertEquals("A\tB\nC\\D", InterestReportSupport.uncell(InterestReportSupport.cell("A\tB\nC\\D")))
        assertEquals("\\t", InterestReportSupport.uncell(InterestReportSupport.cell("\\t")))
    }

    @Test
    fun `report import round-trips accepted interests and approved source feeds`() {
        val feedId = UUID.randomUUID()
        stubInterestSave()
        stubSourceSave()
        stubApproval(feedId)

        assertEquals(2, service().import(userId, sampleReport()))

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

        assertEquals(1, service().import(userId, report))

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
    fun `unsupported report versions write nothing`() {
        val report = sampleReport().copy(version = 2)

        assertThrows<ApiException> { service().import(userId, report) }

        verifyNoInteractions(interests, sources, feeds, approval)
    }

    @Test
    fun `invalid rows are rejected before any write`() {
        val valid = sampleReport().rows.first()
        val invalid = listOf(
            valid.copy(kind = "UNKNOWN"),
            valid.copy(decision = "skipped"),
            valid.copy(label = " "),
            valid.copy(reason = "x".repeat(33)),
            valid.copy(weight = Double.NaN),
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
        for (report in reports) {
            assertThrows<ApiException> { service().import(userId, report) }
        }
        verifyNoInteractions(interests, sources, feeds, approval)
    }

    private fun goldenReport() = InterestImportReport(
        generatedAt = 123,
        rows = listOf(
            InterestReportRow("TOPIC", "A\tB\nC\\D", "a b", "accepted", "manual", 2.0),
            InterestReportRow("SOURCE", "Reuters", "reuters", "disabled", "import", 1.0, "reuters.com", TEST_FEED_URL),
        ),
    )

    private fun goldenText() = listOf(
        "version\t1",
        "generatedAt\t123",
        "kind\tlabel\tkey\tdecision\treason\tweight\thost\tfeedUrl",
        "TOPIC\tA\\tB\\nC\\\\D\ta b\taccepted\tmanual\t2.0\t\t",
        "SOURCE\tReuters\treuters\tdisabled\timport\t1.0\treuters.com\t" + TEST_FEED_URL,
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
        ),
    )

    private fun stubReportRows(feedId: UUID) {
        whenever(interests.findByUserIdOrderByWeightDesc(userId)).thenReturn(reportInterests(feedId))
        whenever(sources.findByUserId(userId)).thenReturn(listOf(source(feedId)))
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
