package timesupapi.readingpage

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNotEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import org.mockito.kotlin.any
import org.mockito.kotlin.argumentCaptor
import org.mockito.kotlin.mock
import org.mockito.kotlin.whenever
import org.springframework.http.HttpStatus
import timesupapi.boards.BoardRepo
import timesupapi.platform.ApiException
import java.util.UUID

class ReadingPageServiceTest {
    private val pages: PublishedPageRepo = mock()
    private val boards: BoardRepo = mock()
    private val service = ReadingPageService(pages, boards)

    private fun stored(slug: String, owner: UUID, tokenHash: String = "hash"): PublishedPageEntity =
        PublishedPageEntity(userId = owner, slug = slug, title = "T", html = "<p>x</p>", tokenHash = tokenHash)

    @Test
    fun publishStoresHashedTokenAndServesWithRealToken() {
        val uid = UUID.randomUUID()
        whenever(pages.existsBySlug("my-week")).thenReturn(false)
        whenever(pages.saveAndFlush(any<PublishedPageEntity>())).thenAnswer { it.getArgument<PublishedPageEntity>(0) }

        val result = service.publish(
            uid,
            PublishBody(slug = "my-week", title = "My Week", html = "<p>hi</p>", boardId = null),
        )

        val captor = argumentCaptor<PublishedPageEntity>()
        org.mockito.kotlin.verify(pages).saveAndFlush(captor.capture())
        assertNotEquals(result.token, captor.firstValue.tokenHash)
        assertEquals(64, captor.firstValue.tokenHash.length)
        whenever(pages.findBySlug("my-week")).thenReturn(captor.firstValue)
        assertEquals("<p>hi</p>", service.serve("my-week", result.token))
    }

    @Test
    fun publishRejectsInvalidOrUnownedBoardId() {
        val uid = UUID.randomUUID()
        val badUuid = assertThrows(ApiException::class.java) {
            service.publish(uid, PublishBody(slug = "my-week", title = "T", html = "<p>x</p>", boardId = "b1"))
        }
        assertEquals(HttpStatus.BAD_REQUEST, badUuid.status)
        val unowned = assertThrows(ApiException::class.java) {
            service.publish(
                uid,
                PublishBody(slug = "my-week", title = "T", html = "<p>x</p>", boardId = UUID.randomUUID().toString()),
            )
        }
        assertEquals(HttpStatus.NOT_FOUND, unowned.status)
    }

    @Test
    fun serveRejectsWrongToken() {
        val uid = UUID.randomUUID()
        whenever(pages.findBySlug("my-week")).thenReturn(stored("my-week", uid))
        val error = assertThrows(ApiException::class.java) { service.serve("my-week", "wrong-token") }
        assertEquals(HttpStatus.NOT_FOUND, error.status)
    }

    @Test
    fun publishRejectsInvalidSlugAndDuplicate() {
        val uid = UUID.randomUUID()
        val invalid = assertThrows(ApiException::class.java) {
            service.publish(uid, PublishBody(slug = "Bad Slug!", title = "T", html = "<p>x</p>", boardId = null))
        }
        assertEquals(HttpStatus.BAD_REQUEST, invalid.status)
        whenever(pages.existsBySlug("taken")).thenReturn(true)
        val duplicate = assertThrows(ApiException::class.java) {
            service.publish(uid, PublishBody(slug = "taken", title = "T", html = "<p>x</p>", boardId = null))
        }
        assertEquals(HttpStatus.CONFLICT, duplicate.status)
    }

    @Test
    fun revokeOnlyDeletesOwnedPages() {
        val uid = UUID.randomUUID()
        val other = UUID.randomUUID()
        whenever(pages.findBySlug("mine")).thenReturn(stored("mine", uid))
        whenever(pages.findBySlug("theirs")).thenReturn(stored("theirs", other))

        service.revoke(uid, "mine")
        val deleted = argumentCaptor<PublishedPageEntity>()
        org.mockito.kotlin.verify(pages).delete(deleted.capture())
        assertEquals("mine", deleted.firstValue.slug)

        val error = assertThrows(ApiException::class.java) { service.revoke(uid, "theirs") }
        assertEquals(HttpStatus.NOT_FOUND, error.status)
    }

    @Test
    fun publishValidatesContentAndNormalizesSlug() {
        val uid = UUID.randomUUID()
        val blankTitle = assertThrows(ApiException::class.java) {
            service.publish(uid, PublishBody(slug = " My-Week ", title = " ", html = "<p>x</p>", boardId = null))
        }
        assertEquals(HttpStatus.BAD_REQUEST, blankTitle.status)
        val blankHtml = assertThrows(ApiException::class.java) {
            service.publish(uid, PublishBody(slug = "my-week", title = "T", html = " ", boardId = null))
        }
        assertEquals(HttpStatus.BAD_REQUEST, blankHtml.status)
        whenever(pages.existsBySlug("my-week")).thenReturn(false)
        whenever(pages.saveAndFlush(any<PublishedPageEntity>())).thenAnswer { it.getArgument<PublishedPageEntity>(0) }
        val result = service.publish(
            uid,
            PublishBody(slug = " My-Week ", title = "T", html = "<p>x</p>", boardId = null),
        )
        assertEquals("my-week", result.slug)
    }

    @Test
    fun serveRejectsMissingTokenAndMineListsPages() {
        val uid = UUID.randomUUID()
        whenever(pages.findBySlug("my-week")).thenReturn(stored("my-week", uid))
        val error = assertThrows(ApiException::class.java) { service.serve("my-week", null) }
        assertEquals(HttpStatus.NOT_FOUND, error.status)
        whenever(pages.findByUserIdOrderByCreatedAtDesc(uid)).thenReturn(listOf(stored("my-week", uid)))
        val mine = service.mine(uid)
        assertEquals(1, mine.size)
        assertEquals("my-week", mine[0].slug)
    }

    @Test
    fun publishRaceMapsConstraintViolationToConflict() {
        val uid = UUID.randomUUID()
        whenever(pages.existsBySlug("race")).thenReturn(false)
        whenever(pages.saveAndFlush(any<PublishedPageEntity>()))
            .thenThrow(org.springframework.dao.DataIntegrityViolationException("duplicate slug"))
        val error = assertThrows(ApiException::class.java) {
            service.publish(uid, PublishBody(slug = "race", title = "T", html = "<p>x</p>", boardId = null))
        }
        assertEquals(HttpStatus.CONFLICT, error.status)
    }
}
