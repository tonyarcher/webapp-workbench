package timesupapi.mcp

import com.fasterxml.jackson.databind.ObjectMapper
import org.junit.jupiter.api.Test
import org.mockito.kotlin.mock
import org.mockito.kotlin.whenever
import timesupapi.interests.ImportBatchEntity
import timesupapi.interests.ImportBatchService
import timesupapi.interests.InterestEntity
import timesupapi.interests.InterestService
import timesupapi.interests.LaneResult
import timesupapi.interests.LaneRow
import timesupapi.interests.PromotionLaneService
import timesupapi.interests.SourceEntity
import timesupapi.interests.SourceService
import java.time.Instant
import java.util.UUID
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class McpInterestToolsTest {
    private val interests: InterestService = mock()
    private val sources: SourceService = mock()
    private val lane: PromotionLaneService = mock()
    private val batches: ImportBatchService = mock()
    private val tools = McpInterestTools(interests, sources, lane, batches)
    private val userId = UUID.randomUUID()

    @Test
    fun interestsIncludeEnabledStateAndSourceDisposition() {
        val key = "reuters"
        val skippedAt = Instant.parse("2026-11-28T12:00:00Z")
        whenever(interests.list(userId)).thenReturn(
            listOf(InterestEntity(userId = userId, kind = "SOURCE", label = "Reuters", key = key, enabled = false)),
        )
        whenever(sources.list(userId)).thenReturn(
            listOf(
                SourceEntity(
                    userId = userId,
                    label = "Reuters",
                    key = key,
                    host = "reuters.com",
                    skippedAt = skippedAt,
                    skipReason = "not relevant",
                ),
            ),
        )

        val row = ((tools.interests(userId) as Map<*, *>)["interests"] as List<*>)[0] as Map<*, *>
        val source = row["source"] as Map<*, *>

        assertEquals(false, row["enabled"])
        assertEquals(skippedAt.toEpochMilli(), source["skippedAt"])
        assertEquals("not relevant", source["skipReason"])
    }

    @Test
    fun topicsAndMissingSourceProfilesHaveNoSourcePayload() {
        whenever(interests.list(userId)).thenReturn(
            listOf(
                InterestEntity(userId = userId, kind = "TOPIC", label = "Energy", key = "energy"),
                InterestEntity(userId = userId, kind = "SOURCE", label = "Missing", key = "missing"),
            ),
        )
        whenever(sources.list(userId)).thenReturn(emptyList())

        val rows = (tools.interests(userId) as Map<*, *>)["interests"] as List<*>

        assertTrue(rows.all { (it as Map<*, *>)["source"] == null })
    }

    @Test
    fun promotionsAndExplanationsCarryStructuredReasons() {
        val row = LaneRow("a1", "Energy story", 1.2, "matched interest: Energy", null, "energy", "Energy")
        whenever(lane.build(userId)).thenReturn(LaneResult(1, listOf(row)))

        val promotions = tools.promotions(userId) as Map<*, *>
        val promoted = (promotions["rows"] as List<*>)[0] as Map<*, *>
        val explanation = tools.explainPromotion(userId, "a1") as Map<*, *>
        val reasons = explanation["reasons"] as List<*>

        assertEquals("energy", promoted["interestKey"])
        assertEquals(true, explanation["promoted"])
        assertEquals("matched_interest", (reasons[0] as Map<*, *>)["type"])
        assertFalse(tools.explainPromotion(userId, "missing").let { (it as Map<*, *>)["promoted"] as Boolean })
    }

    @Test
    fun emptyPromotionsExplainWhy() {
        whenever(lane.build(userId)).thenReturn(LaneResult(1, emptyList(), "promotion lane is disabled"))

        val promotions = tools.promotions(userId) as Map<*, *>

        assertEquals(0, promotions["count"])
        assertEquals("promotion lane is disabled", promotions["emptyReason"])
    }

    @Test
    fun importStatusOmitsFingerprints() {
        val batch = ImportBatchEntity(
            id = UUID.randomUUID(),
            userId = userId,
            fingerprint = "private-import-fingerprint",
            state = "running",
            parsed = 4,
            resolved = 2,
            pending = 2,
        )
        whenever(batches.status(userId)).thenReturn(listOf(batch))

        val result = tools.importStatus(userId) as Map<*, *>
        val json = ObjectMapper().writeValueAsString(result)

        assertEquals(1, (result["batches"] as List<*>).size)
        assertFalse(json.contains(batch.fingerprint))
        assertTrue(json.contains("\"pending\":2"))
    }

    @Test
    fun genericInterestMatchesStillReturnAReason() {
        val row = LaneRow("a1", "Topic match", 1.1, "matched interest")
        whenever(lane.build(userId)).thenReturn(LaneResult(1, listOf(row)))

        val explanation = tools.explainPromotion(userId, "a1") as Map<*, *>
        val reason = (explanation["reasons"] as List<*>)[0] as Map<*, *>

        assertEquals("matched_interest", reason["type"])
        assertEquals(null, reason["key"])
        assertEquals(null, reason["label"])
    }

    @Test
    fun sourceReasonsAreIncludedAlongsideInterestReasons() {
        val row = LaneRow("a1", "Reuters energy story", 1.3, "followed source: Reuters", "Reuters", "energy", "Energy")
        whenever(lane.build(userId)).thenReturn(LaneResult(1, listOf(row)))

        val explanation = tools.explainPromotion(userId, "a1") as Map<*, *>
        val reasons = explanation["reasons"] as List<*>

        assertEquals(2, reasons.size)
        assertEquals("followed_source", (reasons[0] as Map<*, *>)["type"])
        assertEquals("matched_interest", (reasons[1] as Map<*, *>)["type"])
    }
}
