package siloapi.stats

import org.slf4j.LoggerFactory
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import siloapi.articles.ArticleRepo
import siloapi.feeds.FeedRepo
import siloapi.interests.InterestContextRepo
import siloapi.interests.InterestMuteRepo
import siloapi.interests.InterestNodeRepo
import siloapi.interests.InterestSignalRepo
import siloapi.interests.MAX_INTERESTS
import siloapi.interests.MAX_MUTED_KEYS
import siloapi.interests.MAX_SNAPSHOT_BYTES
import siloapi.interests.MAX_SOURCE_REFS
import siloapi.interests.SourceRefRepo
import siloapi.library.LibraryPruner
import kotlin.math.round

@Service
class SiloStatsService(
    private val feeds: FeedRepo,
    private val articles: ArticleRepo,
    private val nodes: InterestNodeRepo,
    private val signals: InterestSignalRepo,
    private val mutes: InterestMuteRepo,
    private val refs: SourceRefRepo,
    private val contexts: InterestContextRepo,
    private val pruner: LibraryPruner? = null,
) {
    private val log = LoggerFactory.getLogger(javaClass)

    @Transactional(readOnly = true)
    fun stats(): SiloStats {
        val prune = pruner?.stats()
        return SiloStats(
            feeds = tableCount(feeds.count(), FEED_ROW_BYTES),
            articles = tableCount(articles.count(), ARTICLE_ROW_BYTES),
            interestNodes = tableCount(nodes.count(), INTEREST_NODE_ROW_BYTES),
            interestSignals = tableCount(signals.count(), INTEREST_SIGNAL_ROW_BYTES),
            interestMutes = tableCount(mutes.count(), INTEREST_MUTE_ROW_BYTES),
            sourceRefs = tableCount(refs.count(), SOURCE_REF_ROW_BYTES),
            interestContexts = tableCount(contexts.count(), INTEREST_CONTEXT_ROW_BYTES),
            perUser = PerUserStats(
                interests = userRowStats(nodes.count(), nodes.countDistinctUsers(), nodes.maxRowsPerUser()),
                signals = userRowStats(signals.count(), signals.countDistinctUsers(), signals.maxRowsPerUser()),
                mutes = userRowStats(mutes.count(), mutes.countDistinctUsers(), mutes.maxRowsPerUser()),
                sourceRefs = userRowStats(refs.count(), refs.countDistinctUsers(), refs.maxRowsPerUser()),
            ),
            lastPruneAt = prune?.lastPrunedAt?.toString(),
            articlesPruned = prune?.articlesPruned ?: 0,
            feedsPruned = prune?.feedsPruned ?: 0,
        )
    }

    @Transactional(readOnly = true)
    fun logSummary(event: String) {
        val stats = stats()
        log.info(
            "silo stats event={} feeds={} articles={} nodes={} signals={} mutes={} refs={} contexts={} maxInterestsPerUser={} maxSourceRefsPerUser={}",
            event,
            stats.feeds.rows,
            stats.articles.rows,
            stats.interestNodes.rows,
            stats.interestSignals.rows,
            stats.interestMutes.rows,
            stats.sourceRefs.rows,
            stats.interestContexts.rows,
            stats.perUser.interests.maxRows,
            stats.perUser.sourceRefs.maxRows,
        )
    }
}

internal fun validateBudgetConstants() {
    check(MAX_INTERESTS_PER_USER == MAX_INTERESTS) { "interests budget drift" }
    check(MAX_MUTED_KEYS_PER_USER == MAX_MUTED_KEYS) { "muted keys budget drift" }
    check(MAX_SOURCE_REFS_PER_USER == MAX_SOURCE_REFS) { "source refs budget drift" }
    check(MAX_SIGNALS_PER_USER == MAX_INTERESTS) { "signals budget drift" }
    check(MAX_SNAPSHOT_BYTES_BUDGET == MAX_SNAPSHOT_BYTES) { "snapshot bytes budget drift" }
}

internal fun tableCount(rows: Long, bytesPerRow: Long): TableCount = TableCount(rows, rows * bytesPerRow)

internal fun userRowStats(totalRows: Long, users: Long, maxRows: Long): UserRowStats {
    if (users <= 0) return UserRowStats(users = 0, maxRows = 0, avgRows = 0.0)
    val avg = round((totalRows.toDouble() / users) * 100.0) / 100.0
    return UserRowStats(users = users, maxRows = maxRows, avgRows = avg)
}
