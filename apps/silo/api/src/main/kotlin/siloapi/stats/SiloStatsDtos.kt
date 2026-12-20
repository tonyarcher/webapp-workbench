package siloapi.stats

import siloapi.interests.MAX_INTERESTS
import siloapi.interests.MAX_MUTED_KEYS
import siloapi.interests.MAX_SNAPSHOT_BYTES
import siloapi.interests.MAX_SOURCE_REFS

data class SiloBudgets(
    val maxInterestsPerUser: Int = MAX_INTERESTS_PER_USER,
    val maxMutedKeysPerUser: Int = MAX_MUTED_KEYS_PER_USER,
    val maxSourceRefsPerUser: Int = MAX_SOURCE_REFS_PER_USER,
    val maxSignalsPerUser: Int = MAX_SIGNALS_PER_USER,
    val maxSnapshotBytes: Int = MAX_SNAPSHOT_BYTES_BUDGET,
    val maxArticles: Int = MAX_ARTICLES,
    val maxFeeds: Int = MAX_FEEDS,
)

data class TableCount(val rows: Long, val estimatedBytes: Long)

data class UserRowStats(val users: Long, val maxRows: Long, val avgRows: Double)

data class SiloStats(
    val feeds: TableCount,
    val articles: TableCount,
    val interestNodes: TableCount,
    val interestSignals: TableCount,
    val interestMutes: TableCount,
    val sourceRefs: TableCount,
    val interestContexts: TableCount,
    val perUser: PerUserStats,
    val budgets: SiloBudgets = SiloBudgets(),
    val lastPruneAt: String? = null,
    val lastPublishAt: String? = null,
    val articlesPruned: Long = 0,
    val feedsPruned: Long = 0,
)

data class PerUserStats(
    val interests: UserRowStats,
    val signals: UserRowStats,
    val mutes: UserRowStats,
    val sourceRefs: UserRowStats,
)

const val MAX_INTERESTS_PER_USER: Int = MAX_INTERESTS
const val MAX_MUTED_KEYS_PER_USER: Int = MAX_MUTED_KEYS
const val MAX_SOURCE_REFS_PER_USER: Int = MAX_SOURCE_REFS
const val MAX_SIGNALS_PER_USER: Int = MAX_INTERESTS
const val MAX_SNAPSHOT_BYTES_BUDGET: Int = MAX_SNAPSHOT_BYTES
const val MAX_ARTICLES: Int = 100_000
const val MAX_FEEDS: Int = 10_000

const val FEED_ROW_BYTES: Long = 256
const val ARTICLE_ROW_BYTES: Long = 512
const val INTEREST_NODE_ROW_BYTES: Long = 192
const val INTEREST_SIGNAL_ROW_BYTES: Long = 160
const val INTEREST_MUTE_ROW_BYTES: Long = 96
const val SOURCE_REF_ROW_BYTES: Long = 320
const val INTEREST_CONTEXT_ROW_BYTES: Long = 64
