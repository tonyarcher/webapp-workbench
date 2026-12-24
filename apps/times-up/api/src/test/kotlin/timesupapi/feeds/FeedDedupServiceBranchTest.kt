package timesupapi.feeds

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import org.mockito.kotlin.any
import org.mockito.kotlin.eq
import org.mockito.kotlin.mock
import org.mockito.kotlin.never
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import org.springframework.http.HttpStatus
import timesupapi.articles.ArticleEntity
import timesupapi.articles.ArticleRepo
import timesupapi.articles.ArticleStateEntity
import timesupapi.articles.ArticleStateId
import timesupapi.articles.ArticleStateRepo
import timesupapi.boards.BoardEntryEntity
import timesupapi.boards.BoardEntryRepo
import timesupapi.boards.SavedArticleEntity
import timesupapi.boards.SavedArticleRepo
import timesupapi.boards.SavedSearchRepo
import timesupapi.platform.ApiException
import timesupapi.platform.IdentityUser
import timesupapi.storage.ArticleBodyEntity
import timesupapi.storage.ArticleBodyRepo
import java.time.Instant
import java.util.Optional
import java.util.UUID

class FeedDedupServiceBranchTest {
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
    private val service = FeedDedupService(
        user, feeds, subs, folders, memberships,
        articles, states, bodies, savedArticles, boardEntries, pendingStates, mock<SavedSearchRepo>(),
    )
    private val uid = UUID.randomUUID()

    @Test
    fun detectReturnsEmptyForSingleFeed() {
        whenever(user.id).thenReturn(uid)
        whenever(subs.findFeedIdsByUserId(uid)).thenReturn(listOf(UUID.randomUUID()))
        val result = service.detect()
        assertTrue(result.groups.isEmpty())
    }

    @Test
    fun detectMapsFoldersAndUnread() {
        val fid = UUID.randomUUID()
        val a = feed(fid, "https://example.com/feed", "")
        val b = feed(UUID.randomUUID(), "https://example.com/feed/", "B")
        stubDetect(a, b, fid)
        val result = service.detect()
        assertEquals(1, result.groups.size)
        assertEquals(listOf(fid.toString()), result.groups[0].feeds[0].folderIds)
        assertEquals(3, result.groups[0].feeds[0].unreadCount)
        assertEquals("https://example.com/feed", result.groups[0].feeds[0].title)
    }

    @Test
    fun mergeRejectsNullSurvivor() {
        val err = assertThrows<ApiException> {
            service.merge(FeedMergeBody(null, listOf(UUID.randomUUID().toString())))
        }
        assertEquals(HttpStatus.BAD_REQUEST, err.status)
    }

    @Test
    fun mergeRejectsBadUuidAndNullDups() {
        val bad = assertThrows<ApiException> {
            service.merge(FeedMergeBody("nope", listOf(UUID.randomUUID().toString())))
        }
        assertEquals(HttpStatus.BAD_REQUEST, bad.status)
        val sid = UUID.randomUUID().toString()
        val nullDups = assertThrows<ApiException> { service.merge(FeedMergeBody(sid, null)) }
        assertEquals(HttpStatus.BAD_REQUEST, nullDups.status)
    }

    @Test
    fun mergeRejectsEmptyAndUnknownDups() {
        val sid = UUID.randomUUID()
        whenever(user.id).thenReturn(uid)
        whenever(subs.findFeedIdsByUserId(uid)).thenReturn(listOf(sid))
        val empty = assertThrows<ApiException> {
            service.merge(FeedMergeBody(sid.toString(), listOf(sid.toString())))
        }
        assertEquals(HttpStatus.BAD_REQUEST, empty.status)
        val unknown = assertThrows<ApiException> {
            service.merge(FeedMergeBody(sid.toString(), listOf(UUID.randomUUID().toString())))
        }
        assertEquals(HttpStatus.NOT_FOUND, unknown.status)
    }

    @Test
    fun mergeKeepsFeedWhenStillSubscribed() {
        val survivor = UUID.randomUUID()
        val dup = UUID.randomUUID()
        stubMinimalMerge(survivor, dup)
        whenever(subs.countByFeedId(dup)).thenReturn(2L)
        val pending = PendingStateEntity(userId = uid, feedId = dup)
        whenever(pendingStates.findByUserIdAndFeedId(uid, dup)).thenReturn(listOf(pending))
        val result = service.merge(FeedMergeBody(survivor.toString(), listOf(dup.toString())))
        assertEquals(listOf(dup.toString()), result.mergedIds)
        assertEquals(survivor, pending.feedId)
        verify(feeds, never()).delete(any())
    }

    @Test
    fun moveFoldersSkipsExistingMembership() {
        val survivor = UUID.randomUUID()
        val dup = UUID.randomUUID()
        val folderId = UUID.randomUUID()
        stubMinimalMerge(survivor, dup, folderId, exists = true)
        val result = service.merge(FeedMergeBody(survivor.toString(), listOf(dup.toString())))
        assertEquals(0, result.movedFolders)
        verify(memberships, never()).save(any())
    }

    @Test
    fun remapStatesHandlesEmptyArticles() {
        val survivor = UUID.randomUUID()
        val dup = UUID.randomUUID()
        stubMinimalMerge(survivor, dup)
        whenever(articles.findByFeedIdIn(listOf(dup))).thenReturn(emptyList())
        val result = service.merge(FeedMergeBody(survivor.toString(), listOf(dup.toString())))
        assertEquals(0, result.remappedStates)
    }

    @Test
    fun copyUsesExistingArticleAndBody() {
        val survivor = UUID.randomUUID()
        val dup = UUID.randomUUID()
        val dupArt = ArticleEntity(id = "da", feedId = dup, guid = "g9", title = "T")
        stubCopyMerge(survivor, dup, dupArt)
        val existing = ArticleEntity(id = "sa", feedId = survivor, guid = "g9", title = "T")
        whenever(articles.findById(any())).thenReturn(Optional.of(existing))
        whenever(bodies.existsById(any())).thenReturn(true)
        val st = ArticleStateEntity(userId = uid, articleId = "da", read = true, starred = false)
        whenever(states.findByUserIdAndArticleIdIn(uid, listOf("da"))).thenReturn(listOf(st))
        whenever(states.findById(ArticleStateId(uid, "sa"))).thenReturn(Optional.of(existingState()))
        val result = service.merge(FeedMergeBody(survivor.toString(), listOf(dup.toString())))
        assertEquals(1, result.remappedStates)
        verify(bodies, never()).save(any())
    }

    @Test
    fun copySavesMissingBody() {
        val survivor = UUID.randomUUID()
        val dup = UUID.randomUUID()
        val dupArt = ArticleEntity(id = "db", feedId = dup, guid = "g8", title = "T")
        stubCopyMerge(survivor, dup, dupArt)
        whenever(articles.findById(any())).thenReturn(Optional.empty())
        whenever(articles.save(any<ArticleEntity>())).thenAnswer { it.getArgument(0) }
        whenever(bodies.existsById(any())).thenReturn(false)
        whenever(bodies.findById("db")).thenReturn(Optional.of(body()))
        val st = ArticleStateEntity(userId = uid, articleId = "db", read = false, starred = true)
        whenever(states.findByUserIdAndArticleIdIn(uid, listOf("db"))).thenReturn(listOf(st))
        whenever(states.findById(any())).thenReturn(Optional.empty())
        val result = service.merge(FeedMergeBody(survivor.toString(), listOf(dup.toString())))
        assertEquals(1, result.remappedStates)
        verify(bodies).save(any())
    }

    @Test
    fun remapDeletesConflictingRefs() {
        val survivor = UUID.randomUUID()
        val dup = UUID.randomUUID()
        val dupArt = ArticleEntity(id = "dx", feedId = dup, guid = "g7", title = "T")
        stubCopyMerge(survivor, dup, dupArt, survivorGuid = "g7")
        whenever(articles.save(any<ArticleEntity>())).thenAnswer { it.getArgument(0) }
        val st = ArticleStateEntity(userId = uid, articleId = "dx", read = false, starred = false)
        whenever(states.findByUserIdAndArticleIdIn(uid, listOf("dx"))).thenReturn(listOf(st))
        whenever(states.findById(any())).thenReturn(Optional.empty())
        val saved = SavedArticleEntity(userId = uid, articleId = "dx")
        whenever(savedArticles.findByUserIdAndArticleIdIn(eq(uid), any())).thenReturn(listOf(saved))
        whenever(savedArticles.findByUserIdAndArticleId(uid, "sx")).thenReturn(SavedArticleEntity())
        whenever(boardEntries.findByUserIdAndArticleIdIn(eq(uid), any())).thenReturn(listOf(board()))
        whenever(boardEntries.findByBoardIdAndArticleId(any(), eq("sx"))).thenReturn(BoardEntryEntity())
        val result = service.merge(FeedMergeBody(survivor.toString(), listOf(dup.toString())))
        assertEquals(1, result.remappedStates)
        verify(savedArticles).delete(saved)
        verify(boardEntries).delete(any())
    }

    @Test
    fun normalizeCoversPortsQueryAndInvalid() {
        assertEquals(
            "https://example.com/feed?a=1",
            FeedDedupService.normalizeFeedUrl("https://example.com:443/feed/?a=1"),
        )
        assertEquals("http://example.com:8080/x", FeedDedupService.normalizeFeedUrl("http://example.com:8080/x"))
        assertEquals("https://example.com/", FeedDedupService.normalizeFeedUrl("https://example.com"))
        assertEquals("notaurl", FeedDedupService.normalizeFeedUrl("notaurl"))
        assertEquals("https://example.com/f", FeedDedupService.normalizeFeedUrl("http://example.com:443/f"))
    }

    @Test
    fun mergeRejectsBadDupUuid() {
        val survivor = UUID.randomUUID()
        whenever(user.id).thenReturn(uid)
        whenever(subs.findFeedIdsByUserId(uid)).thenReturn(listOf(survivor))
        val err = assertThrows<ApiException> {
            service.merge(FeedMergeBody(survivor.toString(), listOf("nope")))
        }
        assertEquals(HttpStatus.BAD_REQUEST, err.status)
    }

    @Test
    fun mergeMismatchWhenFeedEntryAbsent() {
        val survivor = UUID.randomUUID()
        val dup = UUID.randomUUID()
        whenever(user.id).thenReturn(uid)
        whenever(subs.findFeedIdsByUserId(uid)).thenReturn(listOf(survivor, dup))
        whenever(feeds.findAllById(any<Iterable<UUID>>())).thenReturn(
            listOf(feed(survivor, "https://example.com/feed", "S")),
        )
        val err = assertThrows<ApiException> {
            service.merge(FeedMergeBody(survivor.toString(), listOf(dup.toString())))
        }
        assertEquals(HttpStatus.BAD_REQUEST, err.status)
    }

    @Test
    fun mergeRejectsUnownedSurvivor() {
        val survivor = UUID.randomUUID()
        whenever(user.id).thenReturn(uid)
        whenever(subs.findFeedIdsByUserId(uid)).thenReturn(listOf(UUID.randomUUID()))
        val err = assertThrows<ApiException> {
            service.merge(FeedMergeBody(survivor.toString(), listOf(UUID.randomUUID().toString())))
        }
        assertEquals(HttpStatus.NOT_FOUND, err.status)
    }

    @Test
    fun mergeFiltersUnownedDupsWhenOneValidRemains() {
        val survivor = UUID.randomUUID()
        val dup = UUID.randomUUID()
        stubMinimalMerge(survivor, dup)
        val result = service.merge(
            FeedMergeBody(survivor.toString(), listOf(UUID.randomUUID().toString(), dup.toString(), dup.toString())),
        )
        assertEquals(listOf(dup.toString()), result.mergedIds)
    }

    @Test
    fun remapSkipsUnknownArticleState() {
        val survivor = UUID.randomUUID()
        val dup = UUID.randomUUID()
        stubCopyMerge(survivor, dup, ArticleEntity(id = "dz", feedId = dup, guid = "g5", title = "T"), "g5")
        whenever(articles.save(any<ArticleEntity>())).thenAnswer { it.getArgument(0) }
        val ghost = ArticleStateEntity(userId = uid, articleId = "ghost", read = true, starred = false)
        whenever(states.findByUserIdAndArticleIdIn(uid, listOf("dz"))).thenReturn(listOf(ghost))
        val result = service.merge(FeedMergeBody(survivor.toString(), listOf(dup.toString())))
        assertEquals(1, result.remappedStates)
    }

    @Test
    fun remapSavesFreshRefs() {
        val survivor = UUID.randomUUID()
        val dup = UUID.randomUUID()
        stubCopyMerge(survivor, dup, ArticleEntity(id = "dy", feedId = dup, guid = "g6", title = "T"), "g6")
        whenever(articles.save(any<ArticleEntity>())).thenAnswer { it.getArgument(0) }
        val st = ArticleStateEntity(userId = uid, articleId = "dy", read = true, starred = true)
        whenever(states.findByUserIdAndArticleIdIn(uid, listOf("dy"))).thenReturn(listOf(st))
        whenever(states.findById(any())).thenReturn(Optional.empty())
        stubFreshRefs("dy", "sx")
        val result = service.merge(FeedMergeBody(survivor.toString(), listOf(dup.toString())))
        assertEquals(1, result.remappedStates)
        verify(savedArticles).save(any())
        verify(boardEntries).save(any())
    }

    @Test
    fun upsertMergesIntoExistingReadState() {
        val survivor = UUID.randomUUID()
        val dup = UUID.randomUUID()
        stubCopyMerge(survivor, dup, ArticleEntity(id = "dw", feedId = dup, guid = "g4", title = "T"), "g4")
        whenever(articles.save(any<ArticleEntity>())).thenAnswer { it.getArgument(0) }
        val st = ArticleStateEntity(userId = uid, articleId = "dw", read = false, starred = false)
        whenever(states.findByUserIdAndArticleIdIn(uid, listOf("dw"))).thenReturn(listOf(st))
        val existing = ArticleStateEntity(userId = uid, articleId = "sx", read = true, starred = true)
        existing.readAt = Instant.now()
        whenever(states.findById(any())).thenReturn(Optional.of(existing))
        val result = service.merge(FeedMergeBody(survivor.toString(), listOf(dup.toString())))
        assertEquals(1, result.remappedStates)
        assertTrue(existing.read)
    }

    @Test
    fun copySkipsMissingBody() {
        val survivor = UUID.randomUUID()
        val dup = UUID.randomUUID()
        stubCopyMerge(survivor, dup, ArticleEntity(id = "dv", feedId = dup, guid = "g3", title = "T"))
        whenever(articles.findById(any())).thenReturn(Optional.empty())
        whenever(articles.save(any<ArticleEntity>())).thenAnswer { it.getArgument(0) }
        whenever(bodies.existsById(any())).thenReturn(false)
        whenever(bodies.findById("dv")).thenReturn(Optional.empty())
        val st = ArticleStateEntity(userId = uid, articleId = "dv", read = false, starred = false)
        whenever(states.findByUserIdAndArticleIdIn(uid, listOf("dv"))).thenReturn(listOf(st))
        whenever(states.findById(any())).thenReturn(Optional.empty())
        val result = service.merge(FeedMergeBody(survivor.toString(), listOf(dup.toString())))
        assertEquals(1, result.remappedStates)
        verify(bodies, never()).save(any())
    }

    @Test
    fun detectSkipsBlankUrlGroup() {
        val blank1 = feed(UUID.randomUUID(), "", "X")
        val blank2 = feed(UUID.randomUUID(), "", "Y")
        val a = feed(UUID.randomUUID(), "https://example.com/rss", "A")
        stubBlankDetect(blank1, blank2, a)
        val result = service.detect()
        assertEquals(1, result.groups.size)
    }

    private fun stubFreshRefs(articleId: String, targetId: String) {
        whenever(savedArticles.findByUserIdAndArticleIdIn(eq(uid), any<Collection<String>>())).thenReturn(
            listOf(SavedArticleEntity(userId = uid, articleId = articleId)),
        )
        whenever(savedArticles.findByUserIdAndArticleId(uid, targetId)).thenReturn(null)
        whenever(savedArticles.save(any<SavedArticleEntity>())).thenAnswer { it.getArgument(0) }
        val boardId = UUID.randomUUID()
        whenever(boardEntries.findByUserIdAndArticleIdIn(eq(uid), any<Collection<String>>())).thenReturn(
            listOf(BoardEntryEntity(boardId = boardId, articleId = articleId)),
        )
        whenever(boardEntries.findByBoardIdAndArticleId(eq(boardId), eq(targetId))).thenReturn(null)
        whenever(boardEntries.save(any<BoardEntryEntity>())).thenAnswer { it.getArgument(0) }
    }

    private fun stubBlankDetect(blank1: FeedEntity, blank2: FeedEntity, a: FeedEntity) {
        val b = feed(UUID.randomUUID(), "https://example.com/rss/", "B")
        whenever(user.id).thenReturn(uid)
        whenever(subs.findFeedIdsByUserId(uid)).thenReturn(listOf(blank1.id!!, blank2.id!!, a.id!!, b.id!!))
        whenever(feeds.findAllById(any<Collection<UUID>>())).thenReturn(listOf(blank1, blank2, a, b))
        whenever(folders.findByUserIdOrderBySortOrderAscCreatedAtAsc(uid)).thenReturn(emptyList())
        whenever(articles.countUnreadByFeed(eq(uid), any())).thenReturn(emptyList())
    }

    private fun feed(id: UUID, xmlUrl: String, title: String) =
        FeedEntity(id = id, xmlUrl = xmlUrl, title = title, addedAt = Instant.now())

    private fun stubDetect(a: FeedEntity, b: FeedEntity, fid: UUID) {
        whenever(user.id).thenReturn(uid)
        whenever(subs.findFeedIdsByUserId(uid)).thenReturn(listOf(a.id!!, b.id!!))
        whenever(feeds.findAllById(any<Collection<UUID>>())).thenReturn(listOf(a, b))
        whenever(folders.findByUserIdOrderBySortOrderAscCreatedAtAsc(uid)).thenReturn(
            listOf(FolderEntity(id = fid, userId = uid, title = "F")),
        )
        whenever(memberships.findByFeedIdIn(any())).thenReturn(
            listOf(FolderFeedEntity(folderId = fid, feedId = a.id!!)),
        )
        whenever(articles.countUnreadByFeed(eq(uid), any())).thenReturn(listOf(TestUnread(a.id!!, 3)))
    }

    private fun stubMinimalMerge(survivor: UUID, dup: UUID, folderId: UUID? = null, exists: Boolean = false) {
        whenever(user.id).thenReturn(uid)
        whenever(subs.findFeedIdsByUserId(uid)).thenReturn(listOf(survivor, dup))
        whenever(feeds.findAllById(any<Iterable<UUID>>())).thenReturn(
            listOf(feed(survivor, "https://example.com/feed", "S"), feed(dup, "https://example.com/feed/", "D")),
        )
        if (folderId == null) {
            whenever(folders.findByUserIdOrderBySortOrderAscCreatedAtAsc(uid)).thenReturn(emptyList())
        } else {
            whenever(folders.findByUserIdOrderBySortOrderAscCreatedAtAsc(uid)).thenReturn(
                listOf(FolderEntity(id = folderId, userId = uid, title = "F")),
            )
            whenever(memberships.findByFeedId(dup)).thenReturn(listOf(FolderFeedEntity(folderId, dup)))
            whenever(memberships.existsByFolderIdAndFeedId(folderId, survivor)).thenReturn(exists)
        }
        whenever(articles.findByFeedIdIn(listOf(dup))).thenReturn(emptyList())
        whenever(articles.findByFeedIdIn(listOf(survivor))).thenReturn(emptyList())
        whenever(states.findByUserIdAndArticleIdIn(eq(uid), any())).thenReturn(emptyList())
        whenever(pendingStates.findByUserIdAndFeedId(uid, dup)).thenReturn(emptyList())
        whenever(subs.countByFeedId(dup)).thenReturn(0L)
        whenever(feeds.findById(dup)).thenReturn(Optional.empty())
    }

    private fun stubCopyMerge(survivor: UUID, dup: UUID, dupArt: ArticleEntity, survivorGuid: String = "other") {
        whenever(user.id).thenReturn(uid)
        whenever(subs.findFeedIdsByUserId(uid)).thenReturn(listOf(survivor, dup))
        whenever(feeds.findAllById(any<Iterable<UUID>>())).thenReturn(
            listOf(feed(survivor, "https://example.com/feed", "S"), feed(dup, "https://example.com/feed/", "D")),
        )
        whenever(folders.findByUserIdOrderBySortOrderAscCreatedAtAsc(uid)).thenReturn(emptyList())
        whenever(articles.findByFeedIdIn(listOf(dup))).thenReturn(listOf(dupArt))
        val sArt = ArticleEntity(id = "sx", feedId = survivor, guid = survivorGuid, title = "S")
        whenever(articles.findByFeedIdIn(listOf(survivor))).thenReturn(listOf(sArt))
        whenever(savedArticles.findByUserIdAndArticleIdIn(eq(uid), any())).thenReturn(emptyList())
        whenever(boardEntries.findByUserIdAndArticleIdIn(eq(uid), any())).thenReturn(emptyList())
        whenever(pendingStates.findByUserIdAndFeedId(uid, dup)).thenReturn(emptyList())
        whenever(subs.countByFeedId(dup)).thenReturn(0L)
        whenever(feeds.findById(dup)).thenReturn(Optional.empty())
    }

    private fun existingState() = ArticleStateEntity(userId = uid, articleId = "sa", read = false, starred = false)

    private fun body() = ArticleBodyEntity(articleId = "db", contentHtml = "<p>x</p>")

    private fun board() = BoardEntryEntity(boardId = UUID.randomUUID(), articleId = "dx")

    data class TestUnread(override val feedId: java.util.UUID, override val cnt: Long) : ArticleRepo.UnreadCount
}
