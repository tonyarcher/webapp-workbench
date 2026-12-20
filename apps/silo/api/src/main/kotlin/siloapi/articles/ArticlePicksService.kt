package siloapi.articles

import org.springframework.data.domain.PageRequest
import org.springframework.stereotype.Service
import java.time.Clock
import java.time.Duration
import java.time.Instant
import java.util.Locale
import java.util.UUID

data class PickReason(val code: String, val value: String? = null)

/** One ranked pick: the article fields plus why it scored. */
data class ArticlePickJson(
    val id: String,
    val feedId: UUID,
    val title: String,
    val link: String?,
    val domain: String?,
    val author: String?,
    val summary: String?,
    val excerpt: String?,
    val image: String?,
    val canonicalUrl: String?,
    val publishedAt: Instant,
    val score: Double,
    val matchedTerms: List<String>,
    val reason: String,
    val reasons: List<PickReason>,
)

private const val CANDIDATE_WINDOW = 300
private const val MAX_INTEREST_HITS = 3
private const val MAX_MATCHED_TERMS = 3
private const val INTEREST_WEIGHT = 0.2
private const val MIN_TOKEN_LENGTH = 3
internal const val MAX_PICKS_RESPONSE_BYTES = 256_000
private val TERM_TOKEN_SPLIT = Regex("[^\\p{L}\\p{N}]+")

/**
 * Ranked picks over Silo's own articles: the deterministic core of Times Up's
 * SourcePickService (recency + interest-term overlap in the title, per-feed
 * cap), minus the heat term and AI importance — Silo articles carry neither
 * a hot score nor per-user interests. Terms arrive as parameters, so the
 * endpoint stays stateless and stores nothing per user.
 */
@Service
class ArticlePicksService(private val articles: ArticleRepo) {
    internal var clock: Clock = Clock.systemUTC()

    fun picks(
        terms: List<String>,
        feedIds: List<UUID>,
        sinceHours: Int,
        limit: Int,
        perFeedCap: Int,
    ): List<ArticlePickJson> {
        val now = clock.instant()
        val since = now.minus(Duration.ofHours(sinceHours.toLong()))
        val lowered = terms.map { it.lowercase(Locale.ROOT) }.filter { it.isNotEmpty() }.distinct()
        val ranked = candidates(feedIds, since).mapNotNull { score(it, lowered, now, since) }
            .sortedWith(compareByDescending<Scored> { it.pick.score }.thenByDescending { it.publishedAt })
        return select(ranked, limit, perFeedCap)
    }

    private fun candidates(feedIds: List<UUID>, since: Instant): List<ArticleEntity> {
        val page = PageRequest.of(0, CANDIDATE_WINDOW)
        return if (feedIds.isEmpty()) {
            articles.findByPublishedAtGreaterThanEqualOrderByPublishedAtDesc(since, page)
        } else {
            articles.findByPublishedAtGreaterThanEqualAndFeedIdInOrderByPublishedAtDesc(since, feedIds, page)
        }
    }

    private fun select(ranked: List<Scored>, limit: Int, perFeedCap: Int): List<ArticlePickJson> {
        val perFeed = mutableMapOf<UUID, Int>()
        val out = mutableListOf<ArticlePickJson>()
        for (entry in ranked) {
            if (out.size >= limit) break
            val count = perFeed[entry.pick.feedId] ?: 0
            if (count < perFeedCap) {
                perFeed[entry.pick.feedId] = count + 1
                out.add(entry.pick)
            }
        }
        return out
    }

    private data class Scored(val pick: ArticlePickJson, val publishedAt: Instant)

    private fun score(article: ArticleEntity, terms: List<String>, now: Instant, since: Instant): Scored? {
        val matched = matched(article, terms)
        val value = recency(article, now, since) + matched.size * INTEREST_WEIGHT
        return Scored(toPick(article, value, matched), article.publishedAt)
    }

    private fun recency(article: ArticleEntity, now: Instant, since: Instant): Double {
        val windowMs = (now.toEpochMilli() - since.toEpochMilli()).coerceAtLeast(1L)
        val ageMs = (now.toEpochMilli() - article.publishedAt.toEpochMilli()).coerceAtLeast(0L)
        return 1.0 - ageMs.toDouble() / windowMs
    }

    private fun matched(article: ArticleEntity, terms: List<String>): List<String> {
        val title = article.title.lowercase(Locale.ROOT)
        // Interest phrases ("climate policy") rarely appear verbatim in a
        // headline; a term hits when any of its words does.
        return terms.filter { term ->
            term.split(TERM_TOKEN_SPLIT).any { token -> token.length >= MIN_TOKEN_LENGTH && title.contains(token) }
        }.take(MAX_MATCHED_TERMS)
    }

    private fun toPick(article: ArticleEntity, value: Double, matched: List<String>): ArticlePickJson {
        val reason = matched.firstOrNull()?.let { "term: $it" } ?: "recent"
        val reasons = buildList {
            matched.forEach { add(PickReason(code = "term", value = it)) }
            if (isEmpty()) add(PickReason(code = "recent"))
        }
        return ArticlePickJson(
            id = article.id,
            feedId = article.feedId,
            title = article.title,
            link = article.link,
            domain = article.domain,
            author = article.author,
            summary = article.summary,
            excerpt = article.excerpt,
            image = article.image,
            canonicalUrl = article.canonicalUrl,
            publishedAt = article.publishedAt,
            score = value,
            matchedTerms = matched,
            reason = reason,
            reasons = reasons,
        )
    }
}
