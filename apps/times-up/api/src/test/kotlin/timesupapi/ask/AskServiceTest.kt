package timesupapi.ask

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.mockito.kotlin.any
import org.mockito.kotlin.eq
import org.mockito.kotlin.mock
import org.mockito.kotlin.never
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import org.springframework.http.HttpStatus
import timesupapi.ai.AiConfig
import timesupapi.ai.AiQuotaService
import timesupapi.ai.DecisionBackend
import timesupapi.ai.HttpPoster
import timesupapi.ai.HttpResult
import timesupapi.articles.ArticleListQuery
import timesupapi.articles.ArticleListRow
import timesupapi.articles.ArticleScope
import timesupapi.articles.parseArticleScope
import timesupapi.feeds.FeedEntity
import timesupapi.feeds.FeedRepo
import timesupapi.platform.ApiException
import java.time.Instant
import java.util.UUID
import kotlin.test.assertFailsWith

private class FakePoster(private val handler: (method: String, url: String, body: String) -> HttpResult) : HttpPoster {
    override fun get(url: String, headers: Map<String, String>, timeoutMs: Long): HttpResult = handler("GET", url, "")
    override fun post(url: String, headers: Map<String, String>, body: String, timeoutMs: Long): HttpResult =
        handler("POST", url, body)
    override fun delete(url: String, headers: Map<String, String>, timeoutMs: Long): HttpResult =
        handler("DELETE", url, "")
}

class AskServiceTest {
    private val listQuery: ArticleListQuery = mock()
    private val quotas: AiQuotaService = mock()
    private val feeds: FeedRepo = mock()

    private fun service(config: AiConfig = AiConfig(), poster: HttpPoster? = null): AskService = AskService(
        listQuery,
        quotas,
        config,
        DecisionBackend(
            config,
            poster ?: FakePoster { _, _, _ -> throw AssertionError("no HTTP") },
        ),
        feeds,
    )

    private fun doAsk(svc: AskService, uid: UUID, question: String, limit: Int): List<AskResult> =
        svc.ask(uid, question, ArticleScope.All, null, null, limit)

    @Test
    fun askReturnsEmptyWhenNoRows() {
        whenever(listQuery.findAll(any(), any())).thenReturn(emptyList())
        assertTrue(doAsk(service(), UUID.randomUUID(), "grid storage", 5).isEmpty())
    }

    @Test
    fun askReturnsScoredExcerpts() {
        val uid = UUID.randomUUID()
        val row = article("a1", "Grid storage advances")
        whenever(listQuery.findAll(any(), any())).thenReturn(listOf(row))
        whenever(listQuery.findExcerpts(any())).thenReturn(mapOf("a1" to "grid storage excerpt text"))
        val out = doAsk(service(), uid, "grid storage", 5)
        assertEquals(1, out.size)
        assertEquals("a1", out.first().articleId)
    }

    @Test
    fun askFallsBackToQuestionTokens() {
        val uid = UUID.randomUUID()
        val row = article("a3", "Grid storage advances")
        whenever(listQuery.findAll(any(), any())).thenReturn(listOf(row))
        whenever(listQuery.findExcerpts(any())).thenReturn(mapOf("a3" to "grid storage excerpt text"))
        assertEquals(1, doAsk(service(), uid, "x", 5).size)
    }

    @Test
    fun askClampsLimit() {
        val uid = UUID.randomUUID()
        val row = article("a4", "Grid storage advances")
        whenever(listQuery.findAll(any(), any())).thenReturn(listOf(row))
        whenever(listQuery.findExcerpts(any())).thenReturn(mapOf("a4" to "grid storage excerpt text"))
        assertEquals(1, doAsk(service(), uid, "grid storage", 0).size)
        assertEquals(1, doAsk(service(), uid, "grid storage", 100).size)
    }

    @Test
    fun askSkipsBlankText() {
        val uid = UUID.randomUUID()
        val row = article("a5", "Blank text")
        whenever(listQuery.findAll(any(), any())).thenReturn(listOf(row))
        whenever(listQuery.findExcerpts(any())).thenReturn(mapOf("a5" to "   "))
        assertTrue(doAsk(service(), uid, "grid storage", 5).isEmpty())
    }

    @Test
    fun askScoresZeroOnNoMatch() {
        val uid = UUID.randomUUID()
        val row = article("a6", "Unrelated title")
        whenever(listQuery.findAll(any(), any())).thenReturn(listOf(row))
        whenever(listQuery.findExcerpts(any())).thenReturn(mapOf("a6" to "nothing relevant here"))
        val out = doAsk(service(), uid, "grid storage", 5)
        assertEquals(1, out.size)
        assertEquals(0.0, out.first().score)
    }

    @Test
    fun askUsesSummaryWhenNoExcerpt() {
        val uid = UUID.randomUUID()
        val row = article("a7", "Grid storage advances")
        whenever(listQuery.findAll(any(), any())).thenReturn(listOf(row))
        whenever(listQuery.findExcerpts(any())).thenReturn(emptyMap())
        val out = doAsk(service(), uid, "grid storage", 5)
        assertEquals(1, out.size)
        assertEquals("summary", out.first().text)
    }

    @Test
    fun jevSelectionOrdersByDecisionScoreAndConsumesQuotaOnce() {
        val uid = UUID.randomUUID()
        whenever(listQuery.findAll(any(), any())).thenReturn(jevRows())
        whenever(listQuery.findExcerpts(any())).thenReturn(jevExcerpts())
        val config = AiConfig(provider = "decision", decisionApiKey = "test-key")
        val out = doAsk(service(config, jevPoster()), uid, "grid storage", 5)
        assertEquals(listOf("a3", "a2"), out.map { it.articleId })
        assertEquals(listOf(0.95, 0.7), out.map { it.score })
        verify(quotas).consume(eq(uid), eq(30), eq(100))
    }

    private fun jevRows(): List<ArticleListRow> = listOf(
        article("a1", "Grid storage advances"),
        article("a2", "Other"),
        article("a3", "Grid storage news"),
    )

    private fun jevExcerpts(): Map<String, String> = mapOf(
        "a1" to "grid storage excerpt text",
        "a2" to "grid only here",
        "a3" to "storage and grid both",
    )

    private fun jevPoster(): HttpPoster = FakePoster { _, url, _ ->
        when {
            url.endsWith("/v1/models") -> HttpResult(200, "{}")

            url.endsWith("/v1/systemone") -> HttpResult(
                200,
                """{"answers":{"evidence_0":{"noul":0.2},"evidence_1":{"noul":0.95},"evidence_2":{"noul":0.7}}}""",
            )

            else -> throw AssertionError("unexpected $url")
        }
    }

    @Test
    fun missingKeySkipsJevAndQuota() {
        val uid = UUID.randomUUID()
        val row = article("a1", "Grid storage advances")
        whenever(listQuery.findAll(any(), any())).thenReturn(listOf(row))
        whenever(listQuery.findExcerpts(any())).thenReturn(mapOf("a1" to "grid storage excerpt text"))
        val out = doAsk(service(AiConfig(provider = "decision")), uid, "grid storage", 5)
        assertEquals(listOf("a1"), out.map { it.articleId })
        verify(quotas, never()).consume(any(), any(), any())
    }

    @Test
    fun citationCarriesRowFieldsVerbatim() {
        val uid = UUID.randomUUID()
        val feedId = UUID.randomUUID()
        val published = Instant.ofEpochMilli(1_700_000_000_000)
        val row = article("a1", "Grid storage advances", feedId, "https://example.com/a1", published)
        whenever(listQuery.findAll(any(), any())).thenReturn(listOf(row))
        whenever(listQuery.findExcerpts(any())).thenReturn(mapOf("a1" to "verbatim excerpt"))
        whenever(
            feeds.findAllById(any<Iterable<UUID>>()),
        ).thenReturn(listOf(FeedEntity(id = feedId, title = "Daily News")))
        val out = doAsk(service(), uid, "grid storage", 5)
        assertEquals(1, out.size)
        assertEquals("verbatim excerpt", out.first().text)
        assertEquals("https://example.com/a1", out.first().link)
        assertEquals("Daily News", out.first().feedTitle)
        assertEquals(1_700_000_000_000L, out.first().publishedAt)
    }

    @Test
    fun dateRangeRejectedWhenInverted() {
        val err = assertFailsWith<ApiException> {
            service().ask(UUID.randomUUID(), "grid storage", ArticleScope.All, 2000, 1000, 5)
        }
        assertEquals(HttpStatus.BAD_REQUEST, err.status)
    }

    @Test
    fun boardScopeParses() {
        val boardId = UUID.randomUUID()
        val parsed = parseArticleScope("board:$boardId")
        assertEquals(ArticleScope.Board(boardId), parsed)
        assertFailsWith<IllegalArgumentException> { parseArticleScope("board:nope") }
    }

    @Test
    fun validDateRangeIsAccepted() {
        val uid = UUID.randomUUID()
        val row = article("a1", "Grid storage advances")
        whenever(listQuery.findAll(any(), any())).thenReturn(listOf(row))
        whenever(listQuery.findExcerpts(any())).thenReturn(mapOf("a1" to "grid storage excerpt text"))
        val out = service().ask(uid, "grid storage", ArticleScope.All, 1000, 2000, 5)
        assertEquals(1, out.size)
    }

    @Test
    fun openEndedDateRangeIsAccepted() {
        val uid = UUID.randomUUID()
        val row = article("a1", "Grid storage advances")
        whenever(listQuery.findAll(any(), any())).thenReturn(listOf(row))
        whenever(listQuery.findExcerpts(any())).thenReturn(mapOf("a1" to "grid storage excerpt text"))
        val out = service().ask(uid, "grid storage", ArticleScope.All, 1000, null, 5)
        assertEquals(1, out.size)
    }

    @Test
    fun probeFailureFallsBackToLocalRanking() {
        val uid = UUID.randomUUID()
        val row = article("a1", "Grid storage advances")
        whenever(listQuery.findAll(any(), any())).thenReturn(listOf(row))
        whenever(listQuery.findExcerpts(any())).thenReturn(mapOf("a1" to "grid storage excerpt text"))
        val poster = FakePoster { _, _, _ -> HttpResult(500, "down") }
        val config = AiConfig(provider = "decision", decisionApiKey = "test-key")
        val out = doAsk(service(config, poster), uid, "grid storage", 5)
        assertEquals(listOf("a1"), out.map { it.articleId })
        verify(quotas, never()).consume(any(), any(), any())
    }

    @Test
    fun decisionErrorFallsBackToLocalRanking() {
        val uid = UUID.randomUUID()
        val row = article("a1", "Grid storage advances")
        whenever(listQuery.findAll(any(), any())).thenReturn(listOf(row))
        whenever(listQuery.findExcerpts(any())).thenReturn(mapOf("a1" to "grid storage excerpt text"))
        val poster = FakePoster { _, url, _ ->
            if (url.endsWith("/v1/models")) HttpResult(200, "{}") else HttpResult(500, "boom")
        }
        val config = AiConfig(provider = "decision", decisionApiKey = "test-key")
        val out = doAsk(service(config, poster), uid, "grid storage", 5)
        assertEquals(listOf("a1"), out.map { it.articleId })
    }

    @Test
    fun decisionIoFailureFallsBackToLocalRanking() {
        val uid = UUID.randomUUID()
        val row = article("a1", "Grid storage advances")
        whenever(listQuery.findAll(any(), any())).thenReturn(listOf(row))
        whenever(listQuery.findExcerpts(any())).thenReturn(mapOf("a1" to "grid storage excerpt text"))
        val poster = FakePoster { _, url, _ ->
            if (url.endsWith("/v1/models")) HttpResult(200, "{}") else throw java.io.IOException("down")
        }
        val config = AiConfig(provider = "decision", decisionApiKey = "test-key")
        val out = doAsk(service(config, poster), uid, "grid storage", 5)
        assertEquals(listOf("a1"), out.map { it.articleId })
    }

    @Test
    fun belowThresholdAndMissingEvidenceFallsBackLocally() {
        val uid = UUID.randomUUID()
        val rows = listOf(article("a1", "Grid storage advances"), article("a2", "Other"))
        whenever(listQuery.findAll(any(), any())).thenReturn(rows)
        whenever(listQuery.findExcerpts(any())).thenReturn(
            mapOf("a1" to "grid storage excerpt text", "a2" to "grid only here"),
        )
        val poster = FakePoster { _, url, _ ->
            when {
                url.endsWith("/v1/models") -> HttpResult(200, "{}")
                else -> HttpResult(200, """{"answers":{"evidence_0":{"noul":0.1}}}""")
            }
        }
        val config = AiConfig(provider = "decision", decisionApiKey = "test-key")
        val out = doAsk(service(config, poster), uid, "grid storage", 5)
        assertEquals(listOf("a1", "a2"), out.map { it.articleId })
    }

    @Test
    fun skipsRowWithoutExcerptOrSummary() {
        val uid = UUID.randomUUID()
        val row = article("a1", "Grid storage advances").copy(summary = null)
        whenever(listQuery.findAll(any(), any())).thenReturn(listOf(row))
        whenever(listQuery.findExcerpts(any())).thenReturn(emptyMap())
        assertTrue(doAsk(service(), uid, "grid storage", 5).isEmpty())
    }

    @Test
    fun feedTitlesSkipNullIds() {
        val uid = UUID.randomUUID()
        val row = article("a1", "Grid storage advances")
        whenever(listQuery.findAll(any(), any())).thenReturn(listOf(row))
        whenever(listQuery.findExcerpts(any())).thenReturn(mapOf("a1" to "grid storage excerpt text"))
        whenever(feeds.findAllById(any<Iterable<UUID>>())).thenReturn(listOf(FeedEntity(title = "No id")))
        val out = doAsk(service(), uid, "grid storage", 5)
        assertEquals(null, out.first().feedTitle)
    }

    @Test
    fun tokenFallbackWhenParserYieldsNone() {
        val uid = UUID.randomUUID()
        val row = article("a1", "Grid storage advances")
        whenever(listQuery.findAll(any(), any())).thenReturn(listOf(row))
        whenever(listQuery.findExcerpts(any())).thenReturn(mapOf("a1" to "grid storage excerpt text"))
        val out = doAsk(service(), uid, "!!! ???", 5)
        assertEquals(1, out.size)
    }
    private fun article(
        id: String,
        title: String,
        feedId: UUID = UUID.randomUUID(),
        link: String? = null,
        publishedAt: Instant = Instant.now(),
    ): ArticleListRow = ArticleListRow(
        id,
        feedId,
        "g",
        title,
        link,
        null,
        null,
        null,
        "summary",
        null,
        null,
        null,
        publishedAt,
        Instant.now(),
        1f,
        0f,
        0f,
    )
}
