package timesupapi.articles
import jakarta.persistence.criteria.CriteriaBuilder
import jakarta.persistence.criteria.CriteriaQuery
import jakarta.persistence.criteria.Expression
import jakarta.persistence.criteria.Root
import org.mockito.Answers
import org.mockito.kotlin.any
import org.mockito.kotlin.eq
import org.mockito.kotlin.mock
import org.mockito.kotlin.verify
import java.util.UUID
import kotlin.test.Test
import kotlin.test.assertNotNull

class ArticleFilterTest {
    private val cb: CriteriaBuilder = mock(defaultAnswer = Answers.RETURNS_DEEP_STUBS)
    private val query: CriteriaQuery<*> = mock(defaultAnswer = Answers.RETURNS_DEEP_STUBS)
    private val root: Root<ArticleEntity> = mock(defaultAnswer = Answers.RETURNS_DEEP_STUBS)
    private val userId = UUID.randomUUID()
    private val feedId = UUID.randomUUID()

    @Test
    fun allScopeBuilds() {
        val spec = DefaultArticleFilter.spec(userId, ArticleScope.All, false, ArticleSort.NEWEST, null, null)
        assertNotNull(spec.toPredicate(root, query, cb))
    }

    @Test
    fun feedScopeUnreadSince() {
        val spec = DefaultArticleFilter.spec(userId, ArticleScope.Feed(feedId), true, ArticleSort.OLDEST, null, 1_000L)
        assertNotNull(spec.toPredicate(root, query, cb))
    }

    @Test
    fun folderScopeHotCursor() {
        val spec = DefaultArticleFilter.spec(
            userId,
            ArticleScope.Folder(feedId),
            false,
            ArticleSort.HOT,
            CursorPayload(1.0, "a1"),
            null,
        )
        assertNotNull(spec.toPredicate(root, query, cb))
    }

    @Test
    fun newestCursor() {
        val spec = DefaultArticleFilter.spec(
            userId,
            ArticleScope.All,
            false,
            ArticleSort.NEWEST,
            CursorPayload(1_000.0, "a1"),
            null,
        )
        assertNotNull(spec.toPredicate(root, query, cb))
    }

    @Test
    fun oldestCursor() {
        val spec = DefaultArticleFilter.spec(
            userId,
            ArticleScope.All,
            false,
            ArticleSort.OLDEST,
            CursorPayload(1_000.0, "a1"),
            null,
        )
        assertNotNull(spec.toPredicate(root, query, cb))
    }

    @Test
    fun searchQueryBuilds() {
        val spec = DefaultArticleFilter.spec(
            userId,
            ArticleScope.All,
            false,
            ArticleSort.NEWEST,
            null,
            null,
            parseSearchQueryText("battery grid"),
        )
        assertNotNull(spec.toPredicate(root, query, cb))
    }

    @Test
    fun searchUsesTheIndexedFunction() {
        val spec = DefaultArticleFilter.spec(
            userId,
            ArticleScope.All,
            false,
            ArticleSort.NEWEST,
            null,
            null,
            parseSearchQueryText("battery"),
        )

        spec.toPredicate(root, query, cb)

        verify(cb).function(
            eq("rss_search_text"),
            eq(String::class.java),
            any<Expression<*>>(),
            any<Expression<*>>(),
            any<Expression<*>>(),
            any<Expression<*>>(),
            any<Expression<*>>(),
            any<Expression<*>>(),
        )
    }

    @Test
    fun searchOperatorQueryBuilds() {
        val spec = DefaultArticleFilter.spec(
            userId,
            ArticleScope.All,
            false,
            ArticleSort.NEWEST,
            null,
            null,
            parseSearchQueryText(
                "author:ada is:starred after:2026-01-01 before:2026-12-31 feed:grid folder:news has:video min:readtime:5 battery",
            ),
        )
        assertNotNull(spec.toPredicate(root, query, cb))
    }

    @Test
    fun facetOperatorsBuild() {
        val spec = DefaultArticleFilter.spec(
            userId,
            ArticleScope.All,
            false,
            ArticleSort.NEWEST,
            null,
            null,
            parseSearchQueryText("topic:\"phrase:airbus a350\" has:image is:popular batteries"),
        )
        assertNotNull(spec.toPredicate(root, query, cb))
    }

    @Test
    fun lengthBucketsBuild() {
        for (bucket in listOf("short", "medium", "long")) {
            val spec = DefaultArticleFilter.spec(
                userId,
                ArticleScope.All,
                false,
                ArticleSort.NEWEST,
                null,
                null,
                parseSearchQueryText("len:$bucket"),
            )
            assertNotNull(spec.toPredicate(root, query, cb))
        }
    }

    @Test
    fun boardScopeBuilds() {
        val spec = DefaultArticleFilter.spec(userId, ArticleScope.Board(feedId), false, ArticleSort.NEWEST, null, null)
        assertNotNull(spec.toPredicate(root, query, cb))
    }

    @Test
    fun untilBoundBuilds() {
        val spec = DefaultArticleFilter.spec(
            userId,
            ArticleScope.All,
            false,
            ArticleSort.NEWEST,
            null,
            1_000L,
            null,
            2_000L,
        )
        assertNotNull(spec.toPredicate(root, query, cb))
    }

    @Test
    fun interestOperatorBuildsAnExistsPredicate() {
        val spec = DefaultArticleFilter.spec(
            userId,
            ArticleScope.All,
            false,
            ArticleSort.NEWEST,
            null,
            null,
            parseSearchQueryText("interest:Energy"),
        )
        assertNotNull(spec.toPredicate(root, query, cb))
        verify(cb).exists(any())
    }
}
