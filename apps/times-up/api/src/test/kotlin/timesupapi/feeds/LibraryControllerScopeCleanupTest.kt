package timesupapi.feeds

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Test
import org.mockito.kotlin.mock
import org.mockito.kotlin.never
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import timesupapi.boards.SavedSearchEntity
import timesupapi.boards.SavedSearchRepo
import timesupapi.platform.IdentityUser
import java.util.UUID

class LibraryControllerScopeCleanupTest {
    private val user: IdentityUser = mock()
    private val folders: FolderRepo = mock()
    private val library: LibraryService = mock()
    private val savedSearches: SavedSearchRepo = mock()
    private val controller = LibraryController(user, folders, library, savedSearches)
    private val uid = UUID.randomUUID()

    @Test
    fun deleteFolderClearsSavedSearchScopeForOwner() {
        val folderId = UUID.randomUUID()
        whenever(user.id).thenReturn(uid)
        whenever(folders.findById(folderId)).thenReturn(
            java.util.Optional.of(FolderEntity(id = folderId, userId = uid, title = "Tech")),
        )
        val row = SavedSearchEntity(
            id = UUID.randomUUID(),
            userId = uid,
            title = "Folder search",
            query = "battery",
            scopeKind = "folder",
            scopeId = folderId,
        )
        whenever(savedSearches.findByUserIdAndScopeKindAndScopeId(uid, "folder", folderId)).thenReturn(listOf(row))

        controller.deleteFolder(folderId.toString())

        assertEquals("all", row.scopeKind)
        assertNull(row.scopeId)
        verify(savedSearches).saveAll(listOf(row))
    }
}
