package timesupapi.highlights

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import org.mockito.kotlin.any
import org.mockito.kotlin.mock
import org.mockito.kotlin.whenever
import timesupapi.articles.ArticleEntity
import timesupapi.articles.ArticleRepo
import timesupapi.feeds.SubscriptionRepo
import timesupapi.interests.SourceRepo
import timesupapi.platform.ApiException
import java.time.Instant
import java.util.Optional
import java.util.UUID

class HighlightsServiceTest {
    private val highlights: ArticleHighlightRepo = mock()
    private val articles: ArticleRepo = mock()
    private val subs: SubscriptionRepo = mock()
    private val sources: SourceRepo = mock()
    private val service = HighlightsService(highlights, articles, subs, sources)

    private val uid: UUID = UUID.randomUUID()
    private val feedA: UUID = UUID.randomUUID()

    private fun stored(id: UUID, articleId: String = "a1", userId: UUID = uid): ArticleHighlightEntity =
        ArticleHighlightEntity(
            id = id,
            userId = userId,
            articleId = articleId,
            quote = "quoted text",
            prefix = "before",
            suffix = "after",
            color = "yellow",
            note = "old note",
        )

    private fun stubOwnedArticle(articleId: String = "a1") {
        whenever(subs.findFeedIdsByUserId(uid)).thenReturn(listOf(feedA))
        whenever(sources.findByUserId(uid)).thenReturn(emptyList())
        whenever(articles.findById(articleId)).thenReturn(
            Optional.of(ArticleEntity(id = articleId, feedId = feedA, guid = articleId, title = "T")),
        )
    }

    @Test
    fun createStoresHighlightForOwnedArticle() {
        stubOwnedArticle()
        whenever(highlights.save(any<ArticleHighlightEntity>())).thenAnswer {
            it.getArgument<ArticleHighlightEntity>(0)
        }

        val created = service.create(
            uid,
            "a1",
            CreateHighlightBody(
                quote = " quoted text ",
                prefix = "before",
                suffix = "after",
                color = "GREEN",
                note = " hi ",
            ),
        )

        assertEquals("green", created.color)
        assertEquals("quoted text", created.quote)
        assertEquals("hi", created.note)
    }

    @Test
    fun createRejectsBlankQuoteBadColorAndUnownedArticle() {
        stubOwnedArticle()
        val blank = assertThrows(ApiException::class.java) {
            service.create(uid, "a1", CreateHighlightBody(quote = " ", color = "yellow"))
        }
        assertEquals(org.springframework.http.HttpStatus.BAD_REQUEST, blank.status)
        val badColor = assertThrows(ApiException::class.java) {
            service.create(uid, "a1", CreateHighlightBody(quote = "q", color = "rainbow"))
        }
        assertEquals(org.springframework.http.HttpStatus.BAD_REQUEST, badColor.status)
        whenever(articles.findById("zz")).thenReturn(
            Optional.of(ArticleEntity(id = "zz", feedId = UUID.randomUUID(), guid = "zz", title = "T")),
        )
        val unowned = assertThrows(ApiException::class.java) {
            service.create(uid, "zz", CreateHighlightBody(quote = "q", color = "yellow"))
        }
        assertEquals(org.springframework.http.HttpStatus.NOT_FOUND, unowned.status)
    }

    @Test
    fun updateChangesColorAndClearsNote() {
        val hid = UUID.randomUUID()
        whenever(highlights.findByIdAndUserId(hid, uid)).thenReturn(stored(hid))
        whenever(highlights.save(any<ArticleHighlightEntity>())).thenAnswer {
            it.getArgument<ArticleHighlightEntity>(0)
        }

        val updated = service.update(uid, "a1", hid, UpdateHighlightBody(color = "blue", note = ""))

        assertEquals("blue", updated.color)
        assertNull(updated.note)
    }

    @Test
    fun updateAndDeleteRejectOtherUsersHighlight() {
        val hid = UUID.randomUUID()
        val other = UUID.randomUUID()
        whenever(highlights.findByIdAndUserId(hid, uid)).thenReturn(stored(hid, userId = other))
        val updateError = assertThrows(ApiException::class.java) {
            service.update(uid, "a1", hid, UpdateHighlightBody(note = "x"))
        }
        assertEquals(org.springframework.http.HttpStatus.NOT_FOUND, updateError.status)
        val deleteError = assertThrows(ApiException::class.java) { service.delete(uid, "a1", hid) }
        assertEquals(org.springframework.http.HttpStatus.NOT_FOUND, deleteError.status)
    }

    @Test
    fun notesMapArticleMeta() {
        val hid = UUID.randomUUID()
        val row = mock<ArticleHighlightRepo.NoteRow>()
        whenever(row.highlightId).thenReturn(hid)
        whenever(row.articleId).thenReturn("a1")
        whenever(row.quote).thenReturn("quoted text")
        whenever(row.prefix).thenReturn("before")
        whenever(row.suffix).thenReturn("after")
        whenever(row.color).thenReturn("pink")
        whenever(row.note).thenReturn("n")
        whenever(row.createdAt).thenReturn(Instant.parse("2026-12-01T00:00:00Z"))
        whenever(row.articleTitle).thenReturn("Big Story")
        whenever(row.feedId).thenReturn(feedA)
        whenever(row.feedTitle).thenReturn("Daily News")
        whenever(row.publishedAt).thenReturn(Instant.parse("2026-11-30T00:00:00Z"))
        whenever(highlights.notesForUser(uid)).thenReturn(listOf(row))

        val notes = service.notes(uid)

        assertEquals(1, notes.size)
        assertEquals("Big Story", notes[0].articleTitle)
        assertEquals("Daily News", notes[0].feedTitle)
        assertEquals(feedA.toString(), notes[0].feedId)
    }
}
