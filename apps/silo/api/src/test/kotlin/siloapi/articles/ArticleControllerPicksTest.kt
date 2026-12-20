package siloapi.articles

import org.mockito.kotlin.any
import org.mockito.kotlin.argumentCaptor
import org.mockito.kotlin.mock
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import java.util.UUID
import kotlin.test.Test
import kotlin.test.assertEquals

class ArticleControllerPicksTest {
    private val articles: ArticleRepo = mock()
    private val picks: ArticlePicksService = mock()
    private val controller = ArticleController(articles, picks)

    @Test
    fun rankedPicksDefaults() {
        whenever(picks.picks(any(), any(), any(), any(), any())).thenReturn(emptyList())
        val response = controller.rankedPicks(null, null, null, null, null)
        assertEquals(200, response.statusCode.value())
        val termsCaptor = argumentCaptor<List<String>>()
        val feedsCaptor = argumentCaptor<List<UUID>>()
        val sinceCaptor = argumentCaptor<Int>()
        val limitCaptor = argumentCaptor<Int>()
        val capCaptor = argumentCaptor<Int>()
        verify(picks).picks(
            termsCaptor.capture(),
            feedsCaptor.capture(),
            sinceCaptor.capture(),
            limitCaptor.capture(),
            capCaptor.capture(),
        )
        assertEquals(emptyList<String>(), termsCaptor.firstValue)
        assertEquals(emptyList<UUID>(), feedsCaptor.firstValue)
        assertEquals(168, sinceCaptor.firstValue)
        assertEquals(50, limitCaptor.firstValue)
        assertEquals(2, capCaptor.firstValue)
    }

    @Test
    fun rankedPicksPassesThroughProvidedParams() {
        val feedId = UUID.randomUUID()
        whenever(picks.picks(any(), any(), any(), any(), any())).thenReturn(emptyList())
        controller.rankedPicks(listOf("ocean"), listOf(feedId.toString()), 9999, 500, 99)
        verify(picks).picks(listOf("ocean"), listOf(feedId), 720, 100, 10)
    }

    @Test
    fun rankedPicksTrimsToSerializedByteCeiling() {
        val feedId = UUID.randomUUID()
        val big = (1..120).map { i ->
            ArticlePickJson(
                id = "a$i",
                feedId = feedId,
                title = "t".repeat(300),
                link = "https://example.com/${"x".repeat(1200)}",
                domain = "example.com",
                author = "author",
                summary = "s".repeat(3000),
                excerpt = "e".repeat(3000),
                image = "https://img.example.com/${"i".repeat(1200)}",
                canonicalUrl = "https://example.com/${"c".repeat(1200)}",
                publishedAt = java.time.Instant.parse("2026-12-13T12:00:00Z"),
                score = 1.0,
                matchedTerms = listOf("climate"),
                reason = "term: climate",
                reasons = listOf(PickReason(code = "term", value = "climate")),
            )
        }
        whenever(picks.picks(any(), any(), any(), any(), any())).thenReturn(big)
        val response = controller.rankedPicks(listOf("climate"), null, 168, 100, 10)
        val body = response.body ?: emptyList()
        val mapper = com.fasterxml.jackson.databind.ObjectMapper().findAndRegisterModules()
        kotlin.test.assertTrue(body.size < big.size)
        kotlin.test.assertTrue(mapper.writeValueAsBytes(body).size <= MAX_PICKS_RESPONSE_BYTES)
        kotlin.test.assertTrue(body.all { it.reasons.isNotEmpty() })
    }
}
