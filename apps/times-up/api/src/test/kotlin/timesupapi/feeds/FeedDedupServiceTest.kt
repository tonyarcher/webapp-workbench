package timesupapi.feeds

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import org.mockito.kotlin.any
import org.mockito.kotlin.eq
import org.mockito.kotlin.mock
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import org.springframework.http.HttpStatus
import timesupapi.articles.ArticleEntity
import timesupapi.articles.ArticleRepo
import timesupapi.articles.ArticleStateEntity
import timesupapi.articles.ArticleStateId
import timesupapi.articles.ArticleStateRepo
import timesupapi.boards.BoardEntryRepo
import timesupapi.boards.SavedArticleRepo
import timesupapi.boards.SavedSearchEntity
import timesupapi.boards.SavedSearchRepo
import timesupapi.platform.ApiException
import timesupapi.platform.IdentityUser
import timesupapi.storage.ArticleBodyRepo
import java.time.Instant
import java.util.Optional
import java.util.UUID

class FeedDedupServiceTest {
    private val user: IdentityUser = mock()
    private val feeds: FeedRepo = mock()
    private val subs: SubscriptionRepo = mock()
    private val folders: FolderRepo = mock()
    private val memberships: FolderFeedRepo = mock()
    private val articles: ArticleRepo = mock()
    private val states: ArticleStateRepo = mock()
    private val bodies: ArticleBodyRepo = mock()
    private val savedArticles: SavedArticleRepo = mock()
    private val boardEntries: BoardEntryRepo = mock()
    private val pendingStates: PendingStateRepo = mock()
    private val savedSearches: SavedSearchRepo = mock()
    private val service =
        FeedDedupService(
            user,
            feeds,
            subs,
            folders,
            memberships,
            articles,
            states,
            bodies,
            savedArticles,
            boardEntries,
            pendingStates,
            savedSearches,
        )
    private val uid = UUID.randomUUID()

    @Test
    fun normalizeFeedUrlNormalizesHostSchemePortAndSlash() {
        assertEquals(
            "https://example.com/feed",
            FeedDedupService.normalizeFeedUrl("HTTP://WWW.Example.com:443/feed/"),
        )
        assertEquals(
            "http://example.com/feed",
            FeedDedupService.normalizeFeedUrl("http://example.com:80/feed#frag"),
        )
    }

    @Test
    fun detectGroupsSameNormalizedUrl() {
        val a = feed("https://www.example.com/feed/", "A")
        val b = feed("https://example.com/feed", "B")
        val c = feed("https://other.com/rss", "C")
        whenever(user.id).thenReturn(uid)
        whenever(subs.findFeedIdsByUserId(uid)).thenReturn(listOf(a.id!!, b.id!!, c.id!!))
        whenever(feeds.findAllById(any<Collection<UUID>>())).thenReturn(listOf(a, b, c))
        whenever(folders.findByUserIdOrderBySortOrderAscCreatedAtAsc(uid)).thenReturn(emptyList())
        whenever(articles.countUnreadByFeed(eq(uid), any())).thenReturn(emptyList())

        val result = service.detect()

        assertEquals(1, result.groups.size)
        assertEquals("same-normalized-url", result.groups[0].reason)
        assertEquals(2, result.groups[0].feeds.size)
    }

    @Test
    fun mergeRejectsDifferentNormalizedUrl() {
        val survivor = UUID.randomUUID()
        val dup = UUID.randomUUID()
        whenever(user.id).thenReturn(uid)
        whenever(subs.findFeedIdsByUserId(uid)).thenReturn(listOf(survivor, dup))
        whenever(feeds.findAllById(any<Iterable<UUID>>())).thenReturn(
            listOf(feedWithId(survivor, "https://a.example/feed"), feedWithId(dup, "https://b.example/other")),
        )

        val err = assertThrows<ApiException> {
            service.merge(FeedMergeBody(survivor.toString(), listOf(dup.toString())))
        }

        assertEquals(HttpStatus.BAD_REQUEST, err.status)
    }

    @Test
    fun mergeMovesFoldersRemapsStatesAndRemovesDup() {
        val survivor = UUID.randomUUID()
        val dup = UUID.randomUUID()
        val folderId = UUID.randomUUID()
        stubMergeHappyPath(survivor, dup, folderId)

        val result = service.merge(FeedMergeBody(survivor.toString(), listOf(dup.toString())))

        assertEquals(survivor.toString(), result.survivorId)
        assertEquals(listOf(dup.toString()), result.mergedIds)
        assertEquals(1, result.movedFolders)
        assertEquals(1, result.remappedStates)
        verify(memberships).save(any<FolderFeedEntity>())
        verify(memberships).deleteByFeedIdAndFolderIdIn(eq(dup), any())
        verify(states).save(any<ArticleStateEntity>())
        verify(states).deleteAllInBatch(any<List<ArticleStateEntity>>())
        verify(subs).deleteByUserIdAndFeedId(uid, dup)
    }

    @Test
    fun mergeClearsSavedSearchScopeForRemovedDuplicate() {
        val survivor = UUID.randomUUID()
        val dup = UUID.randomUUID()
        val folderId = UUID.randomUUID()
        val ownRow = SavedSearchEntity(id = UUID.randomUUID(), userId = uid, scopeKind = "feed", scopeId = dup)
        val otherRow = SavedSearchEntity(
            id = UUID.randomUUID(),
            userId = UUID.randomUUID(),
            scopeKind = "feed",
            scopeId = dup,
        )
        stubMergeHappyPath(survivor, dup, folderId)
        whenever(savedSearches.findByScopeKindAndScopeId("feed", dup)).thenReturn(listOf(ownRow, otherRow))

        service.merge(FeedMergeBody(survivor.toString(), listOf(dup.toString())))

        assertEquals(listOf("all", "all"), listOf(ownRow.scopeKind, otherRow.scopeKind))
        assertEquals(listOf(null, null), listOf(ownRow.scopeId, otherRow.scopeId))
        verify(savedSearches).saveAll(listOf(ownRow, otherRow))
    }

    @Test
    fun mergeClearsOnlyUsersScopeWhenDuplicateFeedStillHasSubscribers() {
        val survivor = UUID.randomUUID()
        val dup = UUID.randomUUID()
        val folderId = UUID.randomUUID()
        val row = SavedSearchEntity(id = UUID.randomUUID(), userId = uid, scopeKind = "feed", scopeId = dup)
        stubMergeHappyPath(survivor, dup, folderId)
        whenever(subs.countByFeedId(dup)).thenReturn(1L)
        whenever(savedSearches.findByUserIdAndScopeKindAndScopeId(uid, "feed", dup)).thenReturn(listOf(row))

        service.merge(FeedMergeBody(survivor.toString(), listOf(dup.toString())))

        assertEquals("all", row.scopeKind)
        assertEquals(null, row.scopeId)
        verify(savedSearches).saveAll(listOf(row))
        verify(savedSearches, org.mockito.kotlin.never()).findByScopeKindAndScopeId(any(), any())
    }

    private fun stubMergeHappyPath(survivor: UUID, dup: UUID, folderId: UUID) {
        val dupArt = ArticleEntity(id = "da", feedId = dup, guid = "g1", title = "T")
        val survivorArt = ArticleEntity(id = "sa", feedId = survivor, guid = "g1", title = "T")
        val st = ArticleStateEntity(userId = uid, articleId = "da", read = true, starred = true)
        whenever(user.id).thenReturn(uid)
        whenever(subs.findFeedIdsByUserId(uid)).thenReturn(listOf(survivor, dup))
        whenever(feeds.findAllById(any<Iterable<UUID>>())).thenReturn(
            listOf(feedWithId(survivor, "https://example.com/feed"), feedWithId(dup, "https://www.example.com/feed/")),
        )
        whenever(folders.findByUserIdOrderBySortOrderAscCreatedAtAsc(uid)).thenReturn(
            listOf(FolderEntity(id = folderId, userId = uid, title = "F")),
        )
        whenever(memberships.findByFeedId(dup)).thenReturn(listOf(FolderFeedEntity(folderId = folderId, feedId = dup)))
        whenever(memberships.existsByFolderIdAndFeedId(folderId, survivor)).thenReturn(false)
        whenever(articles.findByFeedIdIn(listOf(dup))).thenReturn(listOf(dupArt))
        whenever(articles.findByFeedIdIn(listOf(survivor))).thenReturn(listOf(survivorArt))
        whenever(states.findByUserIdAndArticleIdIn(uid, listOf("da"))).thenReturn(listOf(st))
        whenever(states.findById(ArticleStateId(uid, "sa"))).thenReturn(Optional.empty())
        whenever(savedArticles.findByUserIdAndArticleIdIn(eq(uid), any<Collection<String>>())).thenReturn(emptyList())
        whenever(boardEntries.findByUserIdAndArticleIdIn(eq(uid), any<Collection<String>>())).thenReturn(emptyList())
        whenever(pendingStates.findByUserIdAndFeedId(uid, dup)).thenReturn(emptyList())
        whenever(subs.countByFeedId(dup)).thenReturn(0L)
        whenever(feeds.findById(dup)).thenReturn(Optional.empty())
    }

    @Test
    fun mergeRejectsUnknownSurvivor() {
        val survivor = UUID.randomUUID()
        val dup = UUID.randomUUID()
        whenever(user.id).thenReturn(uid)
        whenever(subs.findFeedIdsByUserId(uid)).thenReturn(listOf(dup))

        val err = assertThrows<ApiException> {
            service.merge(FeedMergeBody(survivor.toString(), listOf(dup.toString())))
        }

        assertEquals(HttpStatus.NOT_FOUND, err.status)
    }

    private fun feed(xmlUrl: String, title: String): FeedEntity =
        FeedEntity(id = UUID.randomUUID(), xmlUrl = xmlUrl, title = title, addedAt = Instant.now())

    private fun feedWithId(id: UUID, xmlUrl: String): FeedEntity =
        FeedEntity(id = id, xmlUrl = xmlUrl, title = xmlUrl, addedAt = Instant.now())
}
