package timesupapi.editions

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/** K1 tier-rendering goldens and link-parity across tiers. */
class EditionTieringTest {
    private fun excerpt(id: String, i: Int) = EditionExcerptJson(
        articleId = "$id-a$i",
        title = "Source $id-a$i",
        text = "Excerpt $id-$i",
    )

    private fun section(id: String, score: Double, count: Int, summary: String? = null, delta: String? = null) =
        EditionSectionJson(
            id = id,
            title = "Section $id",
            summary = summary,
            articleIds = (0 until count).map { "$id-a$it" },
            excerpts = (0 until count).map { excerpt(id, it) },
            scores = EditionSectionScoresJson(worthy = score, interest = score, newness = 0.0, popularity = 0.0),
            delta = delta,
        )

    @Test
    fun `minute picks five excerpts round-robin from ranked sections`() {
        val tiers = EditionTiering.tiersFor(
            listOf(section("low", 1.0, 6), section("top", 9.0, 6), section("mid", 5.0, 6)),
        )
        assertEquals(1, tiers.minute.size)
        assertEquals(EditionTiering.MINUTE_TIER_ID, tiers.minute[0].id)
        assertEquals(EditionTiering.MINUTE_TIER_TITLE, tiers.minute[0].title)
        assertEquals(EditionTiering.MINUTE_EXCERPTS, tiers.minute[0].items.size)
        assertEquals("top-a0", tiers.minute[0].items[0].articleId, "minute leads with the top-ranked source")
    }

    @Test
    fun `five keeps every section capped at three excerpts`() {
        val tiers = EditionTiering.tiersFor(
            listOf(section("low", 1.0, 6), section("top", 9.0, 6), section("mid", 5.0, 6)),
        )
        assertEquals(3, tiers.five.size)
        assertEquals("top", tiers.five[0].id, "five re-ranks by score")
        assertEquals(EditionTiering.FIVE_EXCERPTS, tiers.five[0].items.size)
    }

    @Test
    fun `deep keeps full sections with every cited excerpt`() {
        val tiers = EditionTiering.tiersFor(listOf(section("only", 9.0, 6)))
        assertEquals(6, tiers.deep[0].items.size)
    }

    @Test
    fun `five orders excerpts by Jev score while deep keeps library order`() {
        val sections = listOf(section("a", 9.0, 4))
        val candidates = sections[0].excerpts.take(3)
        val scores = mapOf(candidates[0] to 0.1, candidates[1] to 0.9, candidates[2] to 0.5)
        val tiers = EditionTiering.tiersFor(
            sections,
            minuteKeyExcerpts = listOf(candidates[1]),
            excerptScores = scores,
        )
        assertEquals(listOf("a-a1", "a-a2", "a-a0"), tiers.five[0].items.map { it.articleId })
        assertEquals(0.9, tiers.five[0].items[0].score)
        assertEquals(listOf("a-a1"), tiers.minute[0].items.map { it.articleId })
        assertEquals(0.9, tiers.minute[0].items[0].score)
        assertEquals(listOf("a-a0", "a-a1", "a-a2", "a-a3"), tiers.deep[0].items.map { it.articleId })
        assertTrue(EditionTiering.linkParity(tiers))
    }

    @Test
    fun `link parity holds across tiers`() {
        val tiers = EditionTiering.tiersFor(
            listOf(section("low", 1.0, 6), section("top", 9.0, 6), section("mid", 5.0, 6)),
        )
        assertTrue(EditionTiering.linkParity(tiers))
    }

    @Test
    fun `caller-supplied minute key excerpts keep parity`() {
        val sections = listOf(section("top", 9.0, 6))
        val candidate = excerpt("top", 0)
        val tiers = EditionTiering.tiersFor(sections, minuteKeyExcerpts = listOf(candidate))
        assertEquals(listOf(candidate), tiers.minute[0].items)
        assertTrue(EditionTiering.linkParity(tiers))
    }

    @Test
    fun `linkParity rejects a minute link missing from a deeper tier`() {
        val item = excerpt("x", 0)
        val onlyMinute = EditionTierSectionJson(id = "m", title = "m", items = listOf(item))
        assertEquals(false, EditionTiering.linkParity(EditionTiersJson(minute = listOf(onlyMinute))))
    }

    @Test
    fun `linkParity rejects a five link missing from deep`() {
        val item = excerpt("x", 0)
        val section = EditionTierSectionJson(id = "s", title = "s", items = listOf(item))
        assertEquals(false, EditionTiering.linkParity(EditionTiersJson(five = listOf(section))))
    }

    @Test
    fun `caller-supplied minute excerpts outside five are dropped`() {
        val sections = listOf(section("top", 9.0, 6))
        val outside = EditionExcerptJson(articleId = "top-a9", title = "x", text = "not in five")
        val tiers = EditionTiering.tiersFor(sections, minuteKeyExcerpts = listOf(outside))
        assertTrue(tiers.minute.isEmpty(), "excerpt not in five cannot appear in minute")
        assertTrue(EditionTiering.linkParity(tiers))
    }

    @Test
    fun `empty Jev minute picks fall back while five keeps Jev scores`() {
        val sections = listOf(section("a", 9.0, 4))
        val candidates = sections[0].excerpts.take(3)
        val scores = mapOf(candidates[0] to 0.2, candidates[1] to 0.3, candidates[2] to 0.4)
        val tiers = EditionTiering.tiersFor(sections, minuteKeyExcerpts = emptyList(), excerptScores = scores)
        assertEquals(listOf("a-a2", "a-a1", "a-a0"), tiers.five[0].items.map { it.articleId })
        assertTrue(tiers.minute[0].items.isNotEmpty(), "no Jev key picks -> deterministic minute")
        assertTrue(EditionTiering.linkParity(tiers))
    }

    @Test
    fun `one-section minute never exceeds the deeper tier`() {
        val tiers = EditionTiering.tiersFor(listOf(section("only", 9.0, 6)))
        assertEquals(3, tiers.minute[0].items.size)
        assertTrue(EditionTiering.linkParity(tiers))
    }

    @Test
    fun `sections without excerpts fall back to the cited row title`() {
        val withSummary =
            EditionSectionJson(id = "old", title = "Old story", summary = "Old summary", articleIds = listOf("old-a1"))
        val tiers = EditionTiering.tiersFor(listOf(withSummary))
        assertEquals("Old story", tiers.minute[0].items[0].text)
        assertEquals("old-a1", tiers.minute[0].items[0].articleId)
        assertTrue(EditionTiering.linkParity(tiers))
    }

    @Test
    fun `empty titles do not invent a fallback excerpt`() {
        val blank = EditionSectionJson(id = "blank", title = "", articleIds = listOf("a"))
        val tiers = EditionTiering.tiersFor(listOf(blank))
        assertTrue(tiers.minute.isEmpty())
        assertTrue(tiers.five[0].items.isEmpty() && tiers.deep[0].items.isEmpty())
    }

    @Test
    fun `sections without optional scores still rank`() {
        val bare =
            EditionSectionJson(id = "b", title = "T", articleIds = listOf("a"), excerpts = listOf(excerpt("b", 0)))
        val tiers = EditionTiering.tiersFor(listOf(bare))
        assertEquals(1, tiers.deep.size)
        val partial = bare.copy(scores = EditionSectionScoresJson(worthy = 1.0, interest = 1.0))
        assertEquals(1, EditionTiering.tiersFor(listOf(partial)).deep.size)
    }

    @Test
    fun `empty sections render no tiers`() {
        val tiers = EditionTiering.tiersFor(emptyList())
        assertTrue(tiers.minute.isEmpty() && tiers.five.isEmpty() && tiers.deep.isEmpty())
        assertTrue(EditionTiering.linkParity(tiers))
    }

    @Test
    fun `delta and topic carry through to tier sections`() {
        val tiers = EditionTiering.tiersFor(listOf(section("s", 1.0, 1, delta = "new")))
        assertEquals("new", tiers.deep[0].delta)
    }

    @Test
    fun `parseTiersJson round-trips stored tiers and tolerates missing pieces`() {
        val original = EditionTiering.tiersFor(listOf(section("a", 9.0, 4), section("b", 1.0, 2)))
        val node = com.fasterxml.jackson.databind.ObjectMapper().valueToTree<com.fasterxml.jackson.databind.JsonNode>(
            original,
        )
        val parsed = parseTiersJson(node)
        assertEquals(original, parsed)
        assertEquals(
            EditionTiersJson(),
            parseTiersJson(com.fasterxml.jackson.databind.ObjectMapper().createObjectNode()),
        )
    }

    @Test
    fun `parseTiersJson tolerates missing and malformed fields`() {
        val node = com.fasterxml.jackson.databind.ObjectMapper().readTree(
            """{"minute":[{"id":"x","title":"t","topic":5,"items":"no"},{"id":"y","title":"u","delta":"new",
                "items":[{"articleId":"a","title":"s","text":"q"}]}],"five":"no","deep":null}""",
        )
        val parsed = parseTiersJson(node)
        assertEquals(2, parsed.minute.size)
        assertEquals(null, parsed.minute[0].topic)
        assertTrue(parsed.minute[0].items.isEmpty())
        assertEquals(listOf(EditionExcerptJson("a", "s", "q")), parsed.minute[1].items)
        assertTrue(parsed.five.isEmpty() && parsed.deep.isEmpty())
    }
}
