package timesupapi.editions

import com.fasterxml.jackson.databind.ObjectMapper
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/** K1 Jev-selected minute key excerpts: verbatim, capped, deterministic, parity-safe. */
class EditionKeyExcerptsTest {
    private val mapper = ObjectMapper()

    private fun section(id: String, count: Int, score: Double = 1.0) = EditionSectionJson(
        id = id,
        title = "Section $id",
        articleIds = (0 until count).map { "$id-a$it" },
        excerpts = (0 until count).map { EditionExcerptJson("$id-a$it", "Src $id-$it", "Excerpt $id-$it") },
        scores = EditionSectionScoresJson(worthy = score, interest = score, newness = 0.0, popularity = 0.0),
    )

    @Test
    fun `candidates are exactly the five-tier excerpts`() {
        val sections = listOf(section("a", 6, score = 9.0), section("b", 2, score = 1.0))
        val candidates = EditionKeyExcerpts.candidatesOf(sections)
        val five = EditionTiering.tiersFor(sections).five.flatMap { it.items }
        assertEquals(five, candidates)
        // capped at three per section
        assertEquals(3 + 2, candidates.size)
    }

    @Test
    fun `selected key excerpts map back to verbatim candidates best-first capped`() {
        val candidates = listOf(
            EditionExcerptJson("a1", "S1", "first"),
            EditionExcerptJson("a2", "S2", "second"),
            EditionExcerptJson("a3", "S3", "third"),
        )
        val answers = mapper.readTree(
            """{"key_0":{"noul":0.55},"key_1":{"noul":0.91},"key_2":{"noul":0.70}}""",
        )
        val picked = EditionKeyExcerpts.selectedKeyExcerpts(candidates, answers, max = 2)
        assertEquals(listOf(candidates[1], candidates[2]), picked)
        assertEquals("second", picked[0].text, "verbatim library text, no generated prose")
    }

    @Test
    fun `answers below threshold or malformed are dropped`() {
        val candidates = listOf(EditionExcerptJson("a1", "S1", "x"))
        val answers = mapper.readTree("""{"key_0":{"noul":0.2}}""")
        assertTrue(EditionKeyExcerpts.selectedKeyExcerpts(candidates, answers, 5).isEmpty())
        assertTrue(EditionKeyExcerpts.selectedKeyExcerpts(candidates, mapper.readTree("{}"), 5).isEmpty())
    }

    @Test
    fun `jevScore returns null without a key or backend`() {
        val sections = listOf(section("a", 3))
        assertEquals(null, EditionKeyExcerpts.jevScore(null, timesupapi.ai.AiConfig(), sections, 5))
    }

    @Test
    fun `jevScore maps answers to verbatim candidates scores and minute picks`() {
        val sections = listOf(section("a", 3, score = 9.0))
        val config = timesupapi.ai.AiConfig(decisionApiKey = "test-key")
        val backend = timesupapi.ai.DecisionBackend(
            config,
            keyPoster("""{"answers":{"key_0":{"noul":0.9},"key_1":{"noul":0.1},"key_2":{"noul":0.7}}}"""),
        )
        val result = EditionKeyExcerpts.jevScore(backend, config, sections, 5)
        assertEquals("a-a0", result?.minute?.first()?.articleId)
        assertEquals("Excerpt a-0", result?.minute?.first()?.text)
        assertEquals(setOf("a-a0", "a-a1", "a-a2"), result?.scores?.keys?.map { it.articleId }?.toSet())
        assertEquals(0.9, result?.scores?.values?.first())

        val failing = timesupapi.ai.DecisionBackend(config, keyPoster("""{"answers":{}}"""))
        assertEquals(null, EditionKeyExcerpts.jevScore(failing, config, sections, 5), "no scores -> fallback")

        val noKey = EditionKeyExcerpts.jevScore(backend, config.copy(decisionApiKey = ""), sections, 5)
        assertEquals(null, noKey, "no decision key -> fallback")

        val throwing = timesupapi.ai.DecisionBackend(config, throwingPoster())
        assertEquals(null, EditionKeyExcerpts.jevScore(throwing, config, sections, 5), "transport error -> fallback")

        assertEquals(null, EditionKeyExcerpts.jevScore(backend, config, emptyList(), 5), "no candidates -> fallback")
    }

    private fun throwingPoster() = object : timesupapi.ai.HttpPoster {
        override fun get(url: String, headers: Map<String, String>, timeoutMs: Long): timesupapi.ai.HttpResult =
            throw IllegalStateException("boom")
        override fun post(
            url: String,
            headers: Map<String, String>,
            body: String,
            timeoutMs: Long,
        ): timesupapi.ai.HttpResult = throw IllegalStateException("boom")
        override fun delete(url: String, headers: Map<String, String>, timeoutMs: Long): timesupapi.ai.HttpResult =
            throw IllegalStateException("boom")
    }

    private fun keyPoster(json: String) = object : timesupapi.ai.HttpPoster {
        override fun get(url: String, headers: Map<String, String>, timeoutMs: Long) =
            timesupapi.ai.HttpResult(200, json)
        override fun post(url: String, headers: Map<String, String>, body: String, timeoutMs: Long) =
            timesupapi.ai.HttpResult(200, json)
        override fun delete(url: String, headers: Map<String, String>, timeoutMs: Long) =
            timesupapi.ai.HttpResult(200, "")
    }
}
