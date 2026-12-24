package timesupapi.feeds

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import org.mockito.kotlin.any
import org.mockito.kotlin.mock
import org.mockito.kotlin.never
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import timesupapi.boards.SavedSearchRepo
import timesupapi.platform.IdentityUser
import java.util.UUID

class LibraryControllerScopeBoundaryTest {
    private val user: IdentityUser = mock()
    private val folders: FolderRepo = mock()
    private val library: LibraryService = mock()
    private val savedSearches: SavedSearchRepo = mock()
    private val controller = LibraryController(user, folders, library, savedSearches)
    private val uid = UUID.randomUUID()

    @Test
    fun deleteFolderByOtherUserDoesNotClearSavedSearchScope() {
        val folderId = UUID.randomUUID()
        whenever(user.id).thenReturn(uid)
        whenever(folders.findById(folderId)).thenReturn(
            java.util.Optional.of(FolderEntity(id = folderId, userId = UUID.randomUUID(), title = "Other")),
        )

        controller.deleteFolder(folderId.toString())

        verify(savedSearches, never()).findByUserIdAndScopeKindAndScopeId(any(), any(), any())
    }
}
