package timesupapi.articles

import org.springframework.data.domain.Sort
import org.springframework.http.HttpStatus
import timesupapi.platform.ApiException
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class SearchRankerTest {
    @Test
    fun parseSinceHandlesNullValidAndInvalid() {
        assertNull(DefaultSearchRanker.parseSince(null))
        assertEquals(1234L, DefaultSearchRanker.parseSince("1234"))
        val err = assertFailsWith<ApiException> { DefaultSearchRanker.parseSince("nope") }
        assertEquals(HttpStatus.BAD_REQUEST, err.status)
    }

    @Test
    fun parseQueryAndEmptyQuery() {
        assertNull(DefaultSearchRanker.parseQuery(null))
        assertNull(DefaultSearchRanker.parseQuery("  "))
        val parsed = DefaultSearchRanker.parseQuery("hello")!!
        assertFalse(DefaultSearchRanker.isEmptyQuery(parsed))
        assertFalse(DefaultSearchRanker.isEmptyQuery(DefaultSearchRanker.parseQuery("is:read")!!))
        assertFalse(DefaultSearchRanker.isEmptyQuery(null))
    }

    @Test
    fun sortForBranches() {
        assertEquals(
            Sort.Direction.ASC,
            DefaultSearchRanker.sortFor(ArticleSort.OLDEST).getOrderFor("publishedAt")?.direction,
        )
        assertEquals(Sort.Direction.DESC, DefaultSearchRanker.sortFor(ArticleSort.HOT).getOrderFor("hot")?.direction)
        assertEquals(
            Sort.Direction.DESC,
            DefaultSearchRanker.sortFor(ArticleSort.NEWEST).getOrderFor("publishedAt")?.direction,
        )
        assertEquals(
            Sort.Direction.DESC,
            DefaultSearchRanker.sortFor(ArticleSort.NEED).getOrderFor("publishedAt")?.direction,
        )
    }

    @Test
    fun rankSearchResultsScoresAndSorts() {
        val rows = listOf(
            row("1", title = "other", summary = "match"),
            row("2", title = "match title", summary = "other"),
        )
        val ranked = DefaultSearchRanker.rank(rows, DefaultSearchRanker.parseQuery("match")!!)
        assertEquals("2", ranked.first().id)
        val noTokens = DefaultSearchRanker.rank(rows.reversed(), DefaultSearchRanker.parseQuery("from:all")!!)
        assertEquals(listOf("1", "2"), noTokens.map { it.id })
    }

    private fun row(id: String, title: String, summary: String) = ArticleListRow(
        id = id,
        feedId = java.util.UUID.randomUUID(),
        guid = id,
        title = title,
        link = "https://example.com/$id",
        normLink = "https://example.com/$id",
        domain = "example.com",
        author = "a",
        summary = summary,
        excerpt = null,
        image = null,
        comments = null,
        publishedAt = java.time.Instant.ofEpochMilli(1000L - id.toLong()),
        fetchedAt = java.time.Instant.EPOCH,
        popularity = 0f,
        engagement = 0f,
        hot = 0f,
    )
}
