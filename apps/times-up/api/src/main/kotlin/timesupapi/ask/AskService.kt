package timesupapi.ask

import org.springframework.data.domain.PageRequest
import org.springframework.data.domain.Sort
import org.springframework.http.HttpStatus
import org.springframework.stereotype.Service
import timesupapi.ai.AiConfig
import timesupapi.ai.AiQuotaService
import timesupapi.ai.DecisionBackend
import timesupapi.ai.jsonBody
import timesupapi.articles.ArticleListQuery
import timesupapi.articles.ArticleListRow
import timesupapi.articles.ArticleScope
import timesupapi.articles.ArticleSort
import timesupapi.articles.DefaultArticleFilter
import timesupapi.articles.parseSearchQueryText
import timesupapi.feeds.FeedRepo
import timesupapi.platform.ApiException
import timesupapi.platform.log.log
import java.util.UUID

private const val MAX_CANDIDATES = 200
private const val MAX_RESULTS = 12
private const val ASK_EXCERPT_CHARS = 500
private const val JEV_CANDIDATES = 24
private const val SELECT_AT = 0.40
private const val MIN_TOKEN_CHARS = 3

private data class Candidate(val row: ArticleListRow, val text: String, val localScore: Double)

/**
 * Scoped ask-your-feeds: retrieve from the reader's own library, then let the
 * decision model select which retrieved excerpts answer the question. Every
 * result cites its source row with the verbatim excerpt; no prose is ever
 * generated. When the decision provider is unavailable the local token
 * ranking is used instead, still cited and still consuming no quota.
 */
@Service
class AskService(
    private val listQuery: ArticleListQuery,
    private val quotas: AiQuotaService,
    private val config: AiConfig,
    private val backend: DecisionBackend,
    private val feeds: FeedRepo,
) {
    fun ask(
        userId: UUID,
        question: String,
        scope: ArticleScope,
        fromMs: Long?,
        toMs: Long?,
        limit: Int,
    ): List<AskResult> {
        if (fromMs != null && toMs != null && fromMs > toMs) {
            throw ApiException(HttpStatus.BAD_REQUEST, "invalid date range")
        }
        val parsed = parseSearchQueryText(question)
        val tokens = tokensOf(question, parsed.tokens)
        val spec = DefaultArticleFilter.spec(userId, scope, false, ArticleSort.NEWEST, null, fromMs, parsed, toMs)
        val rows = listQuery.findAll(spec, PageRequest.of(0, MAX_CANDIDATES, Sort.by("publishedAt").descending()))
        val candidates = candidatesOf(rows, listQuery.findExcerpts(rows.map { it.id }), tokens)
        if (candidates.isEmpty()) return emptyList()
        val take = limit.coerceIn(1, MAX_RESULTS)
        val titles = feedTitlesOf(candidates)
        val selected = jevSelection(userId, question, candidates, take)
            ?: candidates.sortedByDescending { it.localScore }.take(take).map { it to it.localScore }
        return selected.map { (candidate, score) -> candidate.toResult(score, titles) }
    }

    private fun jevSelection(
        userId: UUID,
        question: String,
        candidates: List<Candidate>,
        take: Int,
    ): List<Pair<Candidate, Double>>? {
        if (config.decisionApiKey.isBlank() || !backend.probe()) return null
        quotas.consume(userId, config.hourlyLimit, config.dailyLimit)
        val ranked = candidates.sortedByDescending { it.localScore }.take(JEV_CANDIDATES)
        val started = System.currentTimeMillis()
        val answers = try {
            backend.score(stateFor(question, ranked), questionsFor(ranked.size))
        } catch (_: Exception) {
            // score() does not wrap transport failures the way probe() does;
            // any decision-call failure falls back to local ranking.
            logAsk("ask decision failed", ranked.size, started)
            return null
        }
        logAsk("ask decision ok", ranked.size, started)
        val scored = ranked.mapIndexed { i, candidate ->
            candidate to answers.path("evidence_$i").path("noul").asDouble(Double.NaN)
        }.filter { it.second.isFinite() }.sortedByDescending { it.second }
        return scored.filter { it.second >= SELECT_AT }.take(take).ifEmpty { null }
    }

    private fun logAsk(msg: String, candidates: Int, started: Long) {
        log(
            "times-up-api",
            "info",
            msg,
            mapOf(
                "candidates" to candidates.toString(),
                "duration_ms" to (System.currentTimeMillis() - started).toString(),
            ),
        )
    }

    private fun tokensOf(question: String, parsedTokens: List<String>): List<String> =
        parsedTokens.ifEmpty { question.lowercase().split(Regex("\\s+")).filter { it.length >= MIN_TOKEN_CHARS } }

    private fun candidatesOf(
        rows: List<ArticleListRow>,
        excerpts: Map<String, String>,
        tokens: List<String>,
    ): List<Candidate> = rows.mapNotNull { row ->
        val text = listOfNotNull(excerpts[row.id], row.summary).firstOrNull()?.take(ASK_EXCERPT_CHARS)
        if (text.isNullOrBlank()) null else Candidate(row, text, score(tokens, row.title, text))
    }

    private fun stateFor(question: String, ranked: List<Candidate>): String = jsonBody(
        mapOf(
            "question" to question,
            "candidates" to ranked.mapIndexed { i, candidate ->
                mapOf("index" to i, "title" to candidate.row.title, "text" to candidate.text)
            },
        ),
    )

    private fun questionsFor(count: Int): Map<String, Any> = (0 until count).associate { i ->
        "evidence_$i" to mapOf(
            "type" to "noul",
            "instructions" to "Is candidates[$i].text evidence that answers the question?",
        )
    }

    private fun feedTitlesOf(candidates: List<Candidate>): Map<UUID, String> {
        val ids = candidates.map { it.row.feedId }.distinct()
        return feeds.findAllById(ids).mapNotNull { feed -> feed.id?.let { it to feed.title } }.toMap()
    }

    private fun Candidate.toResult(score: Double, titles: Map<UUID, String>): AskResult = AskResult(
        articleId = row.id,
        title = row.title,
        text = text,
        score = score,
        link = row.link,
        feedTitle = titles[row.feedId],
        publishedAt = row.publishedAt.toEpochMilli(),
    )

    private fun score(tokens: List<String>, title: String, text: String): Double {
        if (tokens.isEmpty()) return 0.0
        val hay = (title + " " + text).lowercase()
        var hits = 0
        for (token in tokens) if (hay.contains(token.lowercase())) hits++
        return hits.toDouble() / tokens.size
    }
}
