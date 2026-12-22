package timesupapi.interests

import org.springframework.stereotype.Service
import timesupapi.articles.ArticleEntity
import timesupapi.articles.ArticlePickRepo
import timesupapi.feeds.FolderFeedRepo
import java.time.Clock
import java.time.Duration
import java.time.Instant
import java.util.Locale
import java.util.UUID

private const val NANOS_PER_MILLI = 1_000_000L
private const val GENERAL_PERSPECTIVE = "general"
private const val RECENT_HOURS = 24L
private const val SINGLE_SOURCE_REASON = "single source"
private const val LANE_DISABLED_REASON = "promotion lane is disabled"
private const val NO_CANDIDATES_REASON = "no candidate articles in the last 7 days"
private const val FILTERED_REASON = "all candidates were filtered out"

data class LaneRow(
    val articleId: String,
    val title: String,
    val score: Double,
    val reason: String,
    val sourceLabel: String? = null,
    val interestKey: String? = null,
    val interestLabel: String? = null,
    val highlight: String? = null,
)

/** [emptyReason] explains an empty lane instead of leaving the client to guess. */
data class LaneResult(val builtAt: Long, val rows: List<LaneRow>, val emptyReason: String? = null)

/**
 * R8 daily promotion lane. Candidates come from interest-topic matches and
 * approved background sources; ranking is deterministic and metadata-only.
 * Every row carries a typed reason and a real article title.
 */
@Service
class PromotionLaneService(
    private val interests: InterestRepo,
    private val matcher: InterestMatcher,
    private val sourcePicks: SourcePickService,
    private val articles: ArticlePickRepo,
    private val flags: InterestFlagsService,
    private val actionLog: InterestActionLogService,
    private val mutes: MuteService,
    private val folderFeeds: FolderFeedRepo,
    private val importance: ImportanceService,
    private val highlights: InterestHighlightService,
    private val coverage: CoverageGuard,
    private val corroboration: CorroborationBoost,
) {
    internal var clock: Clock = Clock.systemUTC()
    private val cache = mutableMapOf<String, LaneResult>()

    @Synchronized
    fun build(userId: UUID, limit: Int = 20): LaneResult {
        val now = clock.instant()
        if (!flags.flags().promotionEnabled) {
            return LaneResult(now.toEpochMilli(), emptyList(), LANE_DISABLED_REASON)
        }
        val dayKey = userId.toString() + ":" + now.toString().take(10)
        cache[dayKey]?.let { return it }
        val started = System.nanoTime()
        val since = now.minus(Duration.ofDays(7))
        val candidates = candidates(userId, since)
        val lane = rank(userId, candidates, now, since, limit)
        val emptyReason = if (lane.isEmpty()) {
            if (candidates.ids.isEmpty()) NO_CANDIDATES_REASON else FILTERED_REASON
        } else {
            null
        }
        val result = LaneResult(now.toEpochMilli(), lane, emptyReason)
        try {
            actionLog.record(userId, "promotion", lane.size, candidates.ids.size, elapsedMillis(started))
        } catch (_: Exception) {}
        cache[dayKey] = result
        return result
    }

    /** Cached lane for [userId] today, without triggering a build (Q7 panel). */
    @Synchronized
    fun cached(userId: UUID): LaneResult? {
        val dayKey = userId.toString() + ":" + clock.instant().toString().take(10)
        return cache[dayKey]
    }

    fun invalidate(userId: UUID) {
        val prefix = userId.toString() + ":"
        cache.keys.removeIf { it.startsWith(prefix) }
    }

    private fun candidates(userId: UUID, since: Instant): LaneCandidates {
        val interestRows = interests.findByUserIdAndEnabled(userId, true)
        val keys = interestRows.map { it.key }.toSet()
        val matchedIds = matcher.matchingArticles(keys, since.toEpochMilli()).toSet()
        val sourceRows = sourcePicks.picks(userId, MAX_CANDIDATES)
        val sourceLabels = sourceRows.associate { it.articleId to it.sourceLabel }
        val ids = (matchedIds + sourceRows.map { it.articleId }).take(MAX_CANDIDATES)
        return LaneCandidates(ids, matchedIds, sourceLabels, interestRows)
    }

    private fun rank(
        userId: UUID,
        candidates: LaneCandidates,
        now: Instant,
        since: Instant,
        limit: Int,
    ): List<LaneRow> {
        val articleRows = articles.findAllById(candidates.ids)
        val folders = folderFeeds.findByFeedIdIn(articleRows.map { it.feedId }.distinct())
            .groupBy({ it.feedId }, { it.folderId })
            .mapValues { (_, ids) -> ids.toSet() }
        val rows = articleRows.asSequence()
            .filter { article -> !isMuted(userId, article, folders[article.feedId].orEmpty()) }
            .sortedByDescending { it.publishedAt }
            .mapNotNull { laneRow(it, candidates, now, since) }
            .toList()
        val articlesById = articleRows.associateBy { it.id }
        val boosted = corroborate(corroboration, rows, articlesById, now)
        val items = boosted.map { row -> toGuarded(row, articlesById[row.articleId]) }
        val keptIds = coverage
            .apply(items, MAX_PER_SOURCE, MAX_PER_HOST_FAMILY, MAX_PER_PERSPECTIVE, limit.coerceAtLeast(0))
            .kept
            .map { it.id }
            .toSet()
        val kept = boosted.filter { it.articleId in keptIds }
        return withImportance(userId, kept, articleRows, candidates.interests.map { it.label })
    }

    /**
     * R7: blend batched importance scores into the final top rows only.
     * Bounding to `limit` rows caps model calls per user-day build; the
     * lane's own cache plus the importance fingerprint cache contain cost.
     * Rows the model does not score keep their base score.
     */
    private fun withImportance(
        userId: UUID,
        rows: List<LaneRow>,
        articleRows: List<ArticleEntity>,
        interestLabels: List<String>,
    ): List<LaneRow> {
        // Source-only lanes have no interests to rate against: skip the model.
        if (rows.isEmpty() || interestLabels.isEmpty()) return rows
        val excerpts = articleRows.associate { it.id to (it.excerpt ?: "") }
        val inputs = rows.map { row ->
            ImportanceInput(row.articleId, row.title, excerpts[row.articleId].orEmpty(), interestLabels)
        }
        val byId = importance.score(userId, inputs).associateBy { it.articleId }
        val blended = rows.map { row ->
            val scored = byId[row.articleId] ?: return@map row
            row.copy(score = row.score + IMPORTANCE_WEIGHT * scored.score)
        }
        return blended.sortedByDescending { it.score }
    }

    private fun isMuted(userId: UUID, article: ArticleEntity, folderIds: Set<UUID>): Boolean {
        val body = listOfNotNull(article.summary, article.excerpt).joinToString(" ")
        return mutes.veto(userId, article.title, body, article.author, article.domain, folderIds)
    }

    private fun laneRow(article: ArticleEntity, candidates: LaneCandidates, now: Instant, since: Instant): LaneRow? {
        val sourceLabel = candidates.sourceLabels[article.id]
        if (article.id !in candidates.matchedIds && sourceLabel == null) return null
        val title = article.title.lowercase(Locale.ROOT)
        val matchedInterest = candidates.interests.firstOrNull {
            title.contains(it.label.lowercase(Locale.ROOT))
        }
        val reason = when {
            sourceLabel != null -> "followed source: " + sourceLabel
            matchedInterest != null -> "matched interest: " + matchedInterest.label
            else -> "matched interest"
        }
        val score = score(article, sourceLabel != null, now, since)
        val highlight = highlightFor(article, matchedInterest)
        return LaneRow(
            article.id,
            article.title,
            score,
            reason,
            sourceLabel,
            matchedInterest?.key,
            matchedInterest?.label,
            highlight,
        )
    }

    /** R9: extractive highlight from the article head text for the matched interest. */
    private fun highlightFor(article: ArticleEntity, matched: InterestEntity?): String? {
        if (matched == null) return null
        val text = article.excerpt?.takeIf { it.isNotBlank() } ?: article.summary.orEmpty()
        return highlights.extract(text, matched.label)
    }

    private fun score(article: ArticleEntity, fromSource: Boolean, now: Instant, since: Instant): Double {
        val windowMs = (now.toEpochMilli() - since.toEpochMilli()).coerceAtLeast(1L)
        val ageMs = (now.toEpochMilli() - article.publishedAt.toEpochMilli()).coerceAtLeast(0L)
        val recency = 1.0 - ageMs.toDouble() / windowMs
        val heat = (article.hot.toDouble() / HOT_SCALE).coerceIn(0.0, 1.0)
        return recency + heat * HOT_WEIGHT + if (fromSource) SOURCE_WEIGHT else INTEREST_WEIGHT
    }

    private data class LaneCandidates(
        val ids: List<String>,
        val matchedIds: Set<String>,
        val sourceLabels: Map<String, String>,
        val interests: List<InterestEntity>,
    )

    private companion object {
        const val MAX_CANDIDATES = 200
        const val MAX_PER_SOURCE = 3

        // Heuristic caps for a ~20-row lane: at most five rows per host family
        // keeps one domain from filling the lane. Perspective has no signal
        // on articles yet (R11 scope is source/host), so its cap is reserved
        // unlimited rather than guessed from the matched interest.
        const val MAX_PER_HOST_FAMILY = 5
        const val MAX_PER_PERSPECTIVE = Int.MAX_VALUE
        const val HOT_SCALE = 10_000.0
        const val HOT_WEIGHT = 0.1
        const val SOURCE_WEIGHT = 0.2
        const val INTEREST_WEIGHT = 0.1
        const val IMPORTANCE_WEIGHT = 0.5
    }
}

private fun elapsedMillis(started: Long): Long = (System.nanoTime() - started) / NANOS_PER_MILLI

/**
 * R11 coverage keying: source is the followed-source label, falling
 * back to the article feed then domain; perspective is the matched
 * interest (the viewpoint the row was promoted for), else the source
 * label, else general. Heuristics by design — no perspective data
 * exists on articles.
 */
private fun toGuarded(row: LaneRow, article: ArticleEntity?): GuardedItem = GuardedItem(
    id = row.articleId,
    source = row.sourceLabel ?: article?.feedId?.toString() ?: article?.domain ?: row.articleId,
    hostFamily = hostFamily(article?.domain, article?.feedId?.toString() ?: row.articleId),
    perspective = row.interestLabel ?: row.sourceLabel ?: GENERAL_PERSPECTIVE,
    score = row.score,
)

/** Last two domain labels (www stripped); co.uk-style suffixes over-merge, accepted heuristic. Blank domain falls back to the feed so unrelated feeds never share a family. */
private fun hostFamily(domain: String?, feedKey: String): String {
    val host = domain?.trim()?.lowercase()?.removePrefix("www.").orEmpty()
    if (host.isEmpty()) return feedKey
    return host.split('.').takeLast(2).joinToString(".")
}

private fun corroborate(
    boost: CorroborationBoost,
    rows: List<LaneRow>,
    articlesById: Map<String, ArticleEntity>,
    now: Instant,
): List<LaneRow> {
    if (rows.size < 2) return rows
    val groups = rows.groupBy { row -> canonicalKey(row, articlesById[row.articleId]) }
    val inputs = rows.mapNotNull { row ->
        corroborationInput(row, groups[canonicalKey(row, articlesById[row.articleId])].orEmpty(), articlesById, now)
    }
    if (inputs.isEmpty()) return rows
    val byId = boost.boost(inputs).associateBy { it.articleId }
    return rows.map { row -> applyBoost(row, byId[row.articleId]) }
}

private fun canonicalKey(row: LaneRow, article: ArticleEntity?): String = article?.normLink?.takeIf { it.isNotBlank() }
    ?: article?.canonicalUrl?.takeIf { it.isNotBlank() }
    ?: row.title.lowercase(Locale.ROOT)

private fun corroborationInput(
    row: LaneRow,
    group: List<LaneRow>,
    articlesById: Map<String, ArticleEntity>,
    now: Instant,
): CorroborationInput? {
    if (group.size < 2) return null
    val feeds = group.mapNotNull { articlesById[it.articleId]?.feedId }.distinct().size
    val recent = group.count { member ->
        val published = articlesById[member.articleId]?.publishedAt ?: return@count false
        Duration.between(published, now).toHours() < RECENT_HOURS
    }
    return CorroborationInput(row.articleId, group.size, feeds, recent.toDouble() / group.size)
}

private fun applyBoost(row: LaneRow, scored: CorroborationResult?): LaneRow {
    if (scored == null || scored.boost <= 0.0) return row
    if (scored.reason == SINGLE_SOURCE_REASON) return row.copy(score = row.score + scored.boost)
    return row.copy(score = row.score + scored.boost, reason = row.reason + "; " + scored.reason)
}
