package timesupapi.editions

import com.fasterxml.jackson.databind.ObjectMapper
import java.time.Instant
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class EditionJsonBranchTest {
    private val mapper = ObjectMapper()
    private val start: Instant = Instant.parse("2026-11-20T00:00:00Z")
    private val end: Instant = Instant.parse("2026-11-20T06:00:00Z")

    private fun entity(body: String?) = EditionEntity(
        windowStart = start,
        windowEnd = end,
        status = EDITION_READY,
        body = body,
        model = "m1",
    )

    @Test
    fun missingAndInvalidBodiesRenderEmpty() {
        val none = entity(null).toDetail()
        assertEquals(emptyList(), none.sections)
        assertEquals(null, none.opinion)
        val broken = entity("{not json").toDetail()
        assertEquals(emptyList(), broken.sections)
        assertEquals(null, broken.opinion)
        assertEquals(6L, none.windowHours)
    }

    @Test
    fun nonArraySectionsAndNonTextualOpinion() {
        val body = """{"sections":"nope","opinion":{"text":42}}"""
        val detail = entity(body).toDetail()
        assertEquals(emptyList(), detail.sections)
        assertNull(detail.opinion)
    }

    @Test
    fun sectionFieldsTolerateWrongTypes() {
        val body = """{"sections":[{"id":{},"topic":9,"articleIds":"x","delta":true,
            "scores":{"worthy":1.5,"interest":"high"},
            "excerpts":[{"articleId":"a1","score":"high"},{"articleId":"a2","score":1e999}]}]}"""
        val detail = entity(body).toDetail()
        val section = detail.sections.first()
        assertEquals("", section.id)
        assertNull(section.topic)
        assertEquals(emptyList(), section.articleIds)
        assertNull(section.delta)
        assertNull(section.scores)
        assertEquals(2, section.excerpts.size)
        assertNull(section.excerpts[0].score)
        assertNull(section.excerpts[1].score)
    }

    @Test
    fun fullScoresAndExcerptsParse() {
        val body = """{"opinion":{"text":"op"},
            "sections":[{"id":"s1","topic":"tech","title":"T","summary":"sum","delta":"new",
            "articleIds":["a1","a2"],
            "scores":{"worthy":0.9,"interest":0.5,"newness":0.1,"popularity":0.2},
            "excerpts":[{"articleId":"a1","title":"TA","text":"tx","score":0.75}]}]}"""
        val detail = entity(body).toDetail()
        assertEquals("op", detail.opinion)
        val section = detail.sections.first()
        assertEquals(listOf("a1", "a2"), section.articleIds)
        val scores = section.scores ?: error("scores missing")
        assertEquals(0.9, scores.worthy)
        assertEquals(0.1, scores.newness)
        assertEquals(0.2, scores.popularity)
        assertEquals(0.75, section.excerpts.first().score)
    }

    @Test
    fun scoresWithMissingOptionalFields() {
        val body = """{"sections":[{"scores":{"worthy":1,"interest":2}}]}"""
        val section = entity(body).toDetail().sections.first()
        val scores = section.scores ?: error("scores missing")
        assertNull(scores.newness)
        assertNull(scores.popularity)
    }

    @Test
    fun storedTiersParseAndLegacyRecompute() {
        val tiersBody = """{"tiers":{"minute":[{"id":"m1","title":"Min","topic":"t","delta":"d",
            "items":[{"articleId":"x","title":"X","text":"tx","score":0.5}]}],
            "five":"notarray","deep":[{"items":"nope"}]}}"""
        val withTiers = entity(tiersBody).toDetail()
        assertEquals("m1", withTiers.tiers.minute.first().id)
        assertEquals("t", withTiers.tiers.minute.first().topic)
        assertEquals("d", withTiers.tiers.minute.first().delta)
        assertEquals(emptyList(), withTiers.tiers.five)
        assertEquals("(untitled)", withTiers.tiers.deep.first().title)
        assertEquals(emptyList(), withTiers.tiers.deep.first().items)
        val direct = parseTiersJson(mapper.readTree("""{"minute":[{"topic":3,"delta":4,"items":9}]}"""))
        assertNull(direct.minute.first().topic)
        assertNull(direct.minute.first().delta)
        assertEquals(emptyList(), direct.minute.first().items)
        val legacy = entity("""{"sections":[]}""").toDetail()
        assertEquals(emptyList(), legacy.tiers.minute)
    }

    @Test
    fun metaMapsWindowAndModel() {
        val meta = entity(null).toMeta()
        assertEquals(6L, meta.windowHours)
        assertEquals("m1", meta.model)
    }
}
