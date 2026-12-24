package timesupapi.boards

import org.junit.jupiter.api.Test
import org.mockito.kotlin.any
import org.mockito.kotlin.mock
import org.mockito.kotlin.never
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import java.util.UUID
import kotlin.test.assertEquals
import kotlin.test.assertNull

class SavedSearchScopeCleanupTest {
    private val repo: SavedSearchRepo = mock()
    private val uid = UUID.randomUUID()
    private val targetId = UUID.randomUUID()

    @Test
    fun clearsUserScopedRowsToAll() {
        val row = SavedSearchEntity(
            id = UUID.randomUUID(),
            userId = uid,
            title = "Folder search",
            query = "battery",
            scopeKind = "folder",
            scopeId = targetId,
        )
        whenever(repo.findByUserIdAndScopeKindAndScopeId(uid, "folder", targetId)).thenReturn(listOf(row))

        repo.clearDeletedScope(uid, "folder", targetId)

        assertEquals("all", row.scopeKind)
        assertNull(row.scopeId)
        verify(repo).saveAll(listOf(row))
    }

    @Test
    fun clearsEveryUsersRowsWhenFeedIsRemovedGlobally() {
        val first = SavedSearchEntity(id = UUID.randomUUID(), userId = uid, scopeKind = "feed", scopeId = targetId)
        val second = SavedSearchEntity(
            id = UUID.randomUUID(),
            userId = UUID.randomUUID(),
            scopeKind = "feed",
            scopeId = targetId,
        )
        whenever(repo.findByScopeKindAndScopeId("feed", targetId)).thenReturn(listOf(first, second))

        repo.clearDeletedScope("feed", targetId)

        assertEquals(listOf("all", "all"), listOf(first.scopeKind, second.scopeKind))
        assertNull(first.scopeId)
        assertNull(second.scopeId)
        verify(repo).saveAll(listOf(first, second))
    }

    @Test
    fun emptyResultWritesNothing() {
        whenever(repo.findByUserIdAndScopeKindAndScopeId(uid, "feed", targetId)).thenReturn(emptyList())

        repo.clearDeletedScope(uid, "feed", targetId)

        verify(repo, never()).saveAll(any<Iterable<SavedSearchEntity>>())
    }
}
