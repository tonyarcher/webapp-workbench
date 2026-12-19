package siloapi.stats

import org.junit.jupiter.api.Test
import org.mockito.kotlin.mock
import org.mockito.kotlin.whenever
import siloapi.articles.ArticleRepo
import siloapi.feeds.FeedRepo
import siloapi.interests.InterestContextRepo
import siloapi.interests.InterestMuteRepo
import siloapi.interests.InterestNodeRepo
import siloapi.interests.InterestSignalRepo
import siloapi.interests.SourceRefRepo
import kotlin.test.assertEquals

class SiloStatsServiceTest {
    private val feeds: FeedRepo = mock()
    private val articles: ArticleRepo = mock()
    private val nodes: InterestNodeRepo = mock()
    private val signals: InterestSignalRepo = mock()
    private val mutes: InterestMuteRepo = mock()
    private val refs: SourceRefRepo = mock()
    private val contexts: InterestContextRepo = mock()
    private val service = SiloStatsService(feeds, articles, nodes, signals, mutes, refs, contexts)

    @Test
    fun `computes counts and per-user stats from repos`() {
        stubTableCounts(feeds = 2, articles = 10, nodes = 5, signals = 5, mutes = 2, refs = 4, contexts = 2)
        stubUserStats(
            nodes = UserAgg(users = 2, max = 3),
            signals = UserAgg(users = 2, max = 3),
            mutes = UserAgg(users = 2, max = 1),
            refs = UserAgg(users = 1, max = 4),
        )

        val stats = service.stats()

        assertEquals(2, stats.feeds.rows)
        assertEquals(10 * ARTICLE_ROW_BYTES, stats.articles.estimatedBytes)
        assertEquals(UserRowStats(users = 2, maxRows = 3, avgRows = 2.5), stats.perUser.interests)
        assertEquals(UserRowStats(users = 2, maxRows = 1, avgRows = 1.0), stats.perUser.mutes)
        assertEquals(UserRowStats(users = 1, maxRows = 4, avgRows = 4.0), stats.perUser.sourceRefs)
        assertEquals(MAX_ARTICLES, stats.budgets.maxArticles)
    }

    @Test
    fun `budget constants match validation and documented caps`() {
        validateBudgetConstants()
        val budgets = SiloBudgets()
        assertEquals(500, budgets.maxInterestsPerUser)
        assertEquals(500, budgets.maxMutedKeysPerUser)
        assertEquals(200, budgets.maxSourceRefsPerUser)
        assertEquals(500, budgets.maxSignalsPerUser)
        assertEquals(512_000, budgets.maxSnapshotBytes)
        assertEquals(100_000, budgets.maxArticles)
        assertEquals(10_000, budgets.maxFeeds)
    }

    @Test
    fun `empty per-user counts produce zeros`() {
        assertEquals(
            UserRowStats(users = 0, maxRows = 0, avgRows = 0.0),
            userRowStats(totalRows = 0, users = 0, maxRows = 0),
        )
    }

    private data class UserAgg(val users: Long, val max: Long)

    private fun stubUserStats(nodes: UserAgg, signals: UserAgg, mutes: UserAgg, refs: UserAgg) {
        whenever(this.nodes.countDistinctUsers()).thenReturn(nodes.users)
        whenever(this.nodes.maxRowsPerUser()).thenReturn(nodes.max)
        whenever(this.signals.countDistinctUsers()).thenReturn(signals.users)
        whenever(this.signals.maxRowsPerUser()).thenReturn(signals.max)
        whenever(this.mutes.countDistinctUsers()).thenReturn(mutes.users)
        whenever(this.mutes.maxRowsPerUser()).thenReturn(mutes.max)
        whenever(this.refs.countDistinctUsers()).thenReturn(refs.users)
        whenever(this.refs.maxRowsPerUser()).thenReturn(refs.max)
    }

    private fun stubTableCounts(
        feeds: Long,
        articles: Long,
        nodes: Long,
        signals: Long,
        mutes: Long,
        refs: Long,
        contexts: Long,
    ) {
        whenever(this.feeds.count()).thenReturn(feeds)
        whenever(this.articles.count()).thenReturn(articles)
        whenever(this.nodes.count()).thenReturn(nodes)
        whenever(this.signals.count()).thenReturn(signals)
        whenever(this.mutes.count()).thenReturn(mutes)
        whenever(this.refs.count()).thenReturn(refs)
        whenever(this.contexts.count()).thenReturn(contexts)
    }
}
