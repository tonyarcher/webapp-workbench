package timesupapi.articles
import timesupapi.feeds.firstImageUrl
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

class RankingTest {
    @Test
    fun stripsTrackingParams() {
        val n = normalizeLink("http://www.Example.com/a/?utm_source=x&id=1")
        assertEquals("example.com/a?id=1", n)
    }

    @Test
    fun invalidLinkFallsBackToInput() {
        assertEquals("not a url", normalizeLink("not a url"))
    }

    @Test
    fun popularityAndHot() {
        assertEquals(1.0, popularityScore(1, 0))
        assertEquals(4.0, popularityScore(2, 0))
        assertEquals(63.0, popularityScore(5, 100))
        val hot = hotScore(1.0, 0.0, 1_700_000_000_000L)
        assertTrue(hot > 0)
        assertTrue(hotScore(0.0, -5.0, 0L) < hot)
    }

    @Test
    fun affinityAndVelocity() {
        assertEquals(0.0, affinityBoostScore(-1.0))
        assertTrue(affinityBoostScore(100.0) <= 4.0)
        assertEquals(0.0, velocityBonus(3, null))
        assertEquals(0.0, velocityBonus(3, -1L))
        assertEquals(0.0, velocityBonus(3, 100_000_000L))
        assertTrue(velocityBonus(10, 1_000L) > 0)
    }

    @Test
    fun needScoreIsDeterministicAndBounded() {
        val now = 1_700_000_000_000L
        val score = needScore(
            unread = true,
            affinity = 12.0,
            clusterGrowth = 2.0,
            worthy = 0.8,
            interest = 0.7,
            publishedMs = now - 3_600_000L,
            nowMs = now,
        )
        assertEquals(score, needScore(true, 12.0, 2.0, 0.8, 0.7, now - 3_600_000L, now))
        assertTrue(score in 0.0..1.0)
    }

    @Test
    fun needScoreFavorsUnreadFreshHighSignalArticles() {
        val now = 1_700_000_000_000L
        val strong = needScore(true, 20.0, 3.0, 0.9, 0.9, now - 60_000L, now)
        val weak = needScore(false, 0.0, 0.0, 0.1, 0.1, now - 6L * 24 * 3_600_000, now)
        assertTrue(strong > weak)
    }

    @Test
    fun needScoreRespondsToSignals() {
        val now = 1_700_000_000_000L
        val base = needScore(true, 0.0, 0.0, 0.5, 0.5, now - 3_600_000L, now)
        assertTrue(needScore(true, 50.0, 0.0, 0.5, 0.5, now - 3_600_000L, now) > base)
        assertTrue(needScore(true, 0.0, 5.0, 0.5, 0.5, now - 3_600_000L, now) > base)
        assertTrue(needScore(true, 0.0, 0.0, 1.0, 1.0, now - 3_600_000L, now) > base)
        assertTrue(needScore(true, 0.0, 0.0, 0.5, 0.5, now - 60_000L, now) > base)
        assertTrue(needScore(false, 0.0, 0.0, 0.5, 0.5, now - 3_600_000L, now) < base)
    }

    @Test
    fun queryVariants() {
        assertEquals("example.com/a", normalizeLink("https://example.com/a?utm_source=x"))
        assertEquals("example.com/a?x=1&y=2", normalizeLink("https://example.com/a?x=1&utm_medium=y&y=2"))
        assertEquals("example.com", normalizeLink("https://example.com/"))
    }

    @Test
    fun firstImages() {
        assertEquals(null, firstImageUrl(null))
        assertEquals(null, firstImageUrl(""))
        assertEquals(null, firstImageUrl("<p>no images</p>"))
        assertEquals(
            "https://example.com/l.png",
            firstImageUrl("""<img data-src="https://example.com/l.png" src="https://example.com/s.png">"""),
        )
        assertEquals("https://example.com/s.png", firstImageUrl("<img src=\"https://example.com/s.png\">"))
        assertEquals(
            "https://example.com/b.png",
            firstImageUrl("<img srcset=\"https://example.com/a.png 1x, https://example.com/b.png 2x\">"),
        )
        assertEquals(null, firstImageUrl("<img srcset=\"   \">"))
        assertEquals(null, firstImageUrl("<img src=\"javascript:alert(1)\">"))
        assertEquals("https://example.com/x.png", firstImageUrl("<img src=\"//example.com/x.png\">"))
    }

    @Test
    fun firstImagesExtended() {
        assertEquals("https://base.example/x.png", firstImageUrl("<img src=\"/x.png\">", "https://base.example/p"))
        assertEquals("https://example.com/p.jpg", firstImageUrl("<video poster=\"https://example.com/p.jpg\"></video>"))
        assertEquals(
            "https://example.com/s.png",
            firstImageUrl("<picture><source srcset=\"https://example.com/s.png 1x\"></picture>"),
        )
        assertEquals("https://example.com/lz.png", firstImageUrl("<img data-url=\"https://example.com/lz.png\">"))
        assertNull(firstImageUrl("<img src=\"/x.png\">"))
        assertEquals(
            "https://example.com/large.png",
            firstImageUrl("<img srcset=\"https://example.com/small.png 480w, https://example.com/large.png 1200w\">"),
        )
        assertEquals(
            "https://example.com/big.png",
            firstImageUrl(
                "<img data-srcset=\"https://example.com/small.png 480w, https://example.com/big.png 1200w\">",
            ),
        )
        assertNull(firstImageUrl("<img src=\"/x.png\">", null))
    }
}
