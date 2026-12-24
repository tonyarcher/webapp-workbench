package timesupapi.feeds

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import org.mockito.kotlin.any
import org.mockito.kotlin.mock
import org.mockito.kotlin.never
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import timesupapi.boards.SavedSearchEntity
import timesupapi.boards.SavedSearchRepo
import timesupapi.platform.ApiException
import timesupapi.platform.IdentityUser
import java.util.UUID

class FeedDeleteControllerTest {
    private val user: IdentityUser = mock()
    private val feeds: FeedRepo = mock()
    private val subs: SubscriptionRepo = mock()
    private val memberships: MembershipService = mock()
    private val savedSearches: SavedSearchRepo = mock()
    private val controller = FeedDeleteController(user, feeds, subs, memberships, savedSearches)
    private val uid = UUID.randomUUID()

    @Test
    fun deletesOnlyOwnedFeeds() {
        val owned = UUID.randomUUID()
        val other = UUID.randomUUID()
        whenever(user.id).thenReturn(uid)
        whenever(subs.findFeedIdsByUserId(uid)).thenReturn(listOf(owned))
        whenever(subs.countByFeedId(owned)).thenReturn(0L)

        controller.deleteMany(IdsBody(listOf(owned.toString(), other.toString(), "not-a-uuid")))

        verify(subs).deleteByUserIdAndFeedId(uid, owned)
        verify(subs, never()).deleteByUserIdAndFeedId(uid, other)
    }

    @Test
    fun keepsFeedWhenAnotherSubscriberRemains() {
        val feedId = UUID.randomUUID()
        whenever(user.id).thenReturn(uid)
        whenever(subs.existsByUserIdAndFeedId(uid, feedId)).thenReturn(true)
        whenever(subs.countByFeedId(feedId)).thenReturn(1L)

        controller.delete(feedId.toString())

        verify(subs).deleteByUserIdAndFeedId(uid, feedId)
        verify(feeds, never()).delete(any())
    }

    @Test
    fun deletingFeedClearsSavedSearchScopeForThatUserWhenFeedRemains() {
        val feedId = UUID.randomUUID()
        val row = SavedSearchEntity(
            id = UUID.randomUUID(),
            userId = uid,
            title = "Feed search",
            query = "battery",
            scopeKind = "feed",
            scopeId = feedId,
        )
        whenever(user.id).thenReturn(uid)
        whenever(subs.existsByUserIdAndFeedId(uid, feedId)).thenReturn(true)
        whenever(subs.countByFeedId(feedId)).thenReturn(1L)
        whenever(savedSearches.findByUserIdAndScopeKindAndScopeId(uid, "feed", feedId)).thenReturn(listOf(row))

        controller.delete(feedId.toString())

        assertEquals("all", row.scopeKind)
        assertEquals(null, row.scopeId)
        verify(savedSearches).saveAll(listOf(row))
    }

    @Test
    fun deletingLastSubscriberClearsEveryUsersScope() {
        val feedId = UUID.randomUUID()
        val ownRow = SavedSearchEntity(id = UUID.randomUUID(), userId = uid, scopeKind = "feed", scopeId = feedId)
        val otherRow = SavedSearchEntity(
            id = UUID.randomUUID(),
            userId = UUID.randomUUID(),
            scopeKind = "feed",
            scopeId = feedId,
        )
        whenever(user.id).thenReturn(uid)
        whenever(subs.existsByUserIdAndFeedId(uid, feedId)).thenReturn(true)
        whenever(subs.countByFeedId(feedId)).thenReturn(0L)
        whenever(savedSearches.findByScopeKindAndScopeId("feed", feedId)).thenReturn(listOf(ownRow, otherRow))

        controller.delete(feedId.toString())

        assertEquals(listOf("all", "all"), listOf(ownRow.scopeKind, otherRow.scopeKind))
        assertEquals(listOf(null, null), listOf(ownRow.scopeId, otherRow.scopeId))
        verify(savedSearches).saveAll(listOf(ownRow, otherRow))
    }

    @Test
    fun deletingManyFeedsClearsEachRemovedFeedScope() {
        val first = UUID.randomUUID()
        val second = UUID.randomUUID()
        val firstRow = SavedSearchEntity(id = UUID.randomUUID(), userId = uid, scopeKind = "feed", scopeId = first)
        val secondRow = SavedSearchEntity(id = UUID.randomUUID(), userId = uid, scopeKind = "feed", scopeId = second)
        whenever(user.id).thenReturn(uid)
        whenever(subs.findFeedIdsByUserId(uid)).thenReturn(listOf(first, second))
        whenever(subs.countByFeedId(first)).thenReturn(0L)
        whenever(subs.countByFeedId(second)).thenReturn(0L)
        whenever(savedSearches.findByScopeKindAndScopeId("feed", first)).thenReturn(listOf(firstRow))
        whenever(savedSearches.findByScopeKindAndScopeId("feed", second)).thenReturn(listOf(secondRow))

        controller.deleteMany(IdsBody(listOf(first.toString(), second.toString())))

        assertEquals("all", firstRow.scopeKind)
        assertEquals("all", secondRow.scopeKind)
        assertEquals(null, firstRow.scopeId)
        assertEquals(null, secondRow.scopeId)
    }

    @Test
    fun missingOwnershipIs404() {
        val feedId = UUID.randomUUID()
        whenever(user.id).thenReturn(uid)
        whenever(subs.existsByUserIdAndFeedId(uid, feedId)).thenReturn(false)

        val err = org.junit.jupiter.api.assertThrows<ApiException> { controller.delete(feedId.toString()) }

        assertEquals(org.springframework.http.HttpStatus.NOT_FOUND, err.status)
    }

    @Test
    fun invalidBodyIsRejected() {
        val err = org.junit.jupiter.api.assertThrows<ApiException> { controller.deleteMany(IdsBody(null)) }

        assertEquals(org.springframework.http.HttpStatus.BAD_REQUEST, err.status)
    }
}
