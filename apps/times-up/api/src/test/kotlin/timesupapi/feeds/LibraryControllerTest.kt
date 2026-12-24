package timesupapi.feeds
import org.junit.jupiter.api.Test
import org.mockito.kotlin.any
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import org.springframework.http.MediaType
import org.springframework.security.oauth2.jwt.Jwt
import org.springframework.test.web.servlet.delete
import org.springframework.test.web.servlet.get
import org.springframework.test.web.servlet.post
import org.springframework.test.web.servlet.put
import timesupapi.boards.SavedSearchEntity
import timesupapi.platform.WebSliceTestBase
import java.util.UUID

private fun libJwt(sub: String): Jwt = Jwt.withTokenValue("tok")
    .header("alg", "RS256")
    .claim("sub", sub)
    .claim("preferred_username", "alice")
    .claim("aud", listOf("times-up"))
    .build()

class LibraryControllerTest : WebSliceTestBase() {
    private fun stubAuth(uid: UUID) {
        whenever(decoder.decode(any())).thenReturn(libJwt("u1"))
        whenever(users.findBySubject("u1")).thenReturn(
            UserEntity(id = uid, label = "identity", subject = "u1", username = "alice"),
        )
    }

    private fun folderJson(id: UUID) = FolderJson(id.toString(), "Tech", 0L, 0)

    private fun feedJson(id: UUID, url: String) = FeedJson(id.toString(), "T", url, emptyList(), 0, 0L)

    @Test
    fun missingVersionHeaderIsNotRouted() {
        stubAuth(UUID.randomUUID())
        mvc.get("/library") {
            header("Authorization", "Bearer good")
        }.andExpect {
            status { isNotFound() }
        }
    }

    @Test
    fun libraryReturnsServiceSnapshot() {
        val uid = UUID.randomUUID()
        val feedA = UUID.randomUUID()
        stubAuth(uid)
        whenever(libraryService.library(uid)).thenReturn(
            LibraryJson(listOf(folderJson(UUID.randomUUID())), listOf(feedJson(feedA, "https://a.example/rss"))),
        )

        mvc.get("/library") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
        }.andExpect {
            status { isOk() }
            jsonPath("$.feeds.length()") { value(1) }
        }
    }

    @Test
    fun foldersEndpointReturnsFoldersAlone() {
        val uid = UUID.randomUUID()
        stubAuth(uid)
        whenever(libraryService.folders(uid)).thenReturn(listOf(folderJson(UUID.randomUUID())))
        whenever(libraryService.savedSearches(uid)).thenReturn(emptyList())

        mvc.get("/library/folders") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
        }.andExpect {
            status { isOk() }
            jsonPath("$.folders.length()") { value(1) }
            jsonPath("$.savedSearches.length()") { value(0) }
        }
    }

    @Test
    fun feedsEndpointReturnsNamesAlone() {
        val uid = UUID.randomUUID()
        stubAuth(uid)
        whenever(libraryService.feeds(uid)).thenReturn(listOf(feedJson(UUID.randomUUID(), "https://a.example/rss")))

        mvc.get("/library/feeds") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
        }.andExpect {
            status { isOk() }
            jsonPath("$.feeds.length()") { value(1) }
            jsonPath("$.feeds[0].unread") { value(0) }
        }
    }

    @Test
    fun countsEndpointReturnsBadges() {
        val uid = UUID.randomUUID()
        val feedA = UUID.randomUUID()
        stubAuth(uid)
        whenever(libraryService.counts(uid)).thenReturn(LibraryCountsJson(mapOf(feedA.toString() to 7), emptyMap()))

        mvc.get("/library/counts") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
        }.andExpect {
            status { isOk() }
            jsonPath("$.counts['$feedA']") { value(7) }
        }
    }

    @Test
    fun reorderSavesBulkOrder() {
        val uid = UUID.randomUUID()
        val folderA = UUID.randomUUID()
        val folderB = UUID.randomUUID()
        stubAuth(uid)
        val rows = listOf(
            FolderEntity(id = folderA, userId = uid, title = "A", sortOrder = 0),
            FolderEntity(id = folderB, userId = uid, title = "B", sortOrder = 1),
        )
        whenever(folders.findAllById(any<List<UUID>>())).thenReturn(rows)

        mvc.post("/folders/reorder") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
            contentType = MediaType.APPLICATION_JSON
            content = """{"ids":["$folderB","$folderA","not-a-uuid","${UUID.randomUUID()}"]}"""
        }.andExpect {
            status { isOk() }
        }
        verify(folders).saveAll(
            org.mockito.kotlin.check<List<FolderEntity>> {
                assert(it.first { e -> e.id == folderB }.sortOrder == 0)
                assert(it.first { e -> e.id == folderA }.sortOrder == 1)
            },
        )
    }

    @Test
    fun createFolderValidates() {
        stubAuth(UUID.randomUUID())
        mvc.post("/folders") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
            contentType = MediaType.APPLICATION_JSON
            content = """{}"""
        }.andExpect {
            status { isBadRequest() }
        }
        mvc.post("/folders") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
            contentType = MediaType.APPLICATION_JSON
            content = """{"title":"   "}"""
        }.andExpect {
            status { isBadRequest() }
        }
    }

    @Test
    fun createFolderReusesExisting() {
        val uid = UUID.randomUUID()
        val folderId = UUID.randomUUID()
        stubAuth(uid)
        whenever(folders.findByUserIdAndTitle(uid, "Tech")).thenReturn(
            FolderEntity(id = folderId, userId = uid, title = "Tech"),
        )
        mvc.post("/folders") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
            contentType = MediaType.APPLICATION_JSON
            content = """{"title":"  Tech  "}"""
        }.andExpect {
            status { isOk() }
            jsonPath("$.id") { value(folderId.toString()) }
        }
        verify(folders, org.mockito.kotlin.never()).save(any())
    }

    @Test
    fun deleteFolderValidates() {
        stubAuth(UUID.randomUUID())
        mvc.delete("/folders/nope") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
        }.andExpect {
            status { isBadRequest() }
        }
    }

    private fun stubOwnedFolderWithSearch(uid: UUID, folderId: UUID): SavedSearchEntity {
        stubAuth(uid)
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
        return row
    }

    @Test
    fun deleteFolderRemovesOwnedAndClearsSavedSearchScope() {
        val uid = UUID.randomUUID()
        val folderId = UUID.randomUUID()
        val row = stubOwnedFolderWithSearch(uid, folderId)
        mvc.delete("/folders/$folderId") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
        }.andExpect {
            status { isOk() }
        }
        verify(folders).delete(any())
        assert(row.scopeKind == "all")
        assert(row.scopeId == null)
        verify(savedSearches).saveAll(listOf(row))
    }

    @Test
    fun deleteFolderByOtherUserDoesNotClearSavedSearchScope() {
        val uid = UUID.randomUUID()
        val folderId = UUID.randomUUID()
        stubAuth(uid)
        whenever(folders.findById(folderId)).thenReturn(
            java.util.Optional.of(FolderEntity(id = folderId, userId = UUID.randomUUID(), title = "Other")),
        )
        mvc.delete("/folders/$folderId") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
        }.andExpect {
            status { isOk() }
        }
        verify(savedSearches, org.mockito.kotlin.never()).findByUserIdAndScopeKindAndScopeId(any(), any(), any())
    }

    @Test
    fun reorderEmptyIds() {
        stubAuth(UUID.randomUUID())
        mvc.post("/folders/reorder") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
            contentType = MediaType.APPLICATION_JSON
            content = """{"ids":[]}"""
        }.andExpect {
            status { isOk() }
        }
    }

    @Test
    fun reorderMissingIds() {
        stubAuth(UUID.randomUUID())
        mvc.post("/folders/reorder") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
            contentType = MediaType.APPLICATION_JSON
            content = """{}"""
        }.andExpect {
            status { isBadRequest() }
        }
    }

    @Test
    fun reorderSavedSearches() {
        val uid = UUID.randomUUID()
        val a = UUID.randomUUID()
        val b = UUID.randomUUID()
        stubAuth(uid)
        val rows = listOf(
            SavedSearchEntity(id = a, userId = uid, title = "A", query = "a", sortOrder = 0),
            SavedSearchEntity(id = b, userId = uid, title = "B", query = "b", sortOrder = 1),
        )
        whenever(savedSearches.findByUserIdAndIdIn(uid, listOf(b, a))).thenReturn(rows)

        mvc.post("/saved-searches/reorder") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
            contentType = MediaType.APPLICATION_JSON
            content = """{"ids":["$b","$a"]}"""
        }.andExpect {
            status { isOk() }
        }
        verify(savedSearches).saveAll(
            org.mockito.kotlin.check<List<SavedSearchEntity>> {
                assert(it.first { e -> e.id == b }.sortOrder == 0)
                assert(it.first { e -> e.id == a }.sortOrder == 1)
            },
        )
    }

    @Test
    fun createSavedSearch() {
        val uid = UUID.randomUUID()
        val id = UUID.randomUUID()
        stubAuth(uid)
        whenever(savedSearches.save(any<SavedSearchEntity>())).thenAnswer { inv ->
            (inv.arguments[0] as SavedSearchEntity).apply { this.id = id }
        }

        mvc.post("/saved-searches") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
            contentType = MediaType.APPLICATION_JSON
            content = """{"title":"Batteries","query":"is:unread battery","scopeKind":"all"}"""
        }.andExpect {
            status { isOk() }
            jsonPath("$.id") { value(id.toString()) }
            jsonPath("$.title") { value("Batteries") }
            jsonPath("$.query") { value("is:unread battery") }
        }
    }

    @Test
    fun updateAndDeleteSavedSearch() {
        val uid = UUID.randomUUID()
        val id = UUID.randomUUID()
        stubAuth(uid)
        val row = SavedSearchEntity(id = id, userId = uid, title = "Old", query = "q")
        whenever(savedSearches.findByUserIdAndId(uid, id)).thenReturn(row)
        whenever(savedSearches.save(any<SavedSearchEntity>())).thenAnswer { it.arguments[0] }

        mvc.put("/saved-searches/$id") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
            contentType = MediaType.APPLICATION_JSON
            content = """{"title":"New","query":"is:starred"}"""
        }.andExpect {
            status { isOk() }
            jsonPath("$.title") { value("New") }
            jsonPath("$.query") { value("is:starred") }
        }

        mvc.delete("/saved-searches/$id") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
        }.andExpect {
            status { isOk() }
        }
        verify(savedSearches).delete(row)
    }

    @Test
    fun createSavedSearchRequiresTitle() {
        stubAuth(UUID.randomUUID())
        mvc.post("/saved-searches") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
            contentType = MediaType.APPLICATION_JSON
            content = """{"title":" "}"""
        }.andExpect { status { isBadRequest() } }
    }

    @Test
    fun createSavedSearchWithFolderScope() {
        val uid = UUID.randomUUID()
        val scopeId = UUID.randomUUID()
        stubAuth(uid)
        whenever(savedSearches.save(any<SavedSearchEntity>())).thenAnswer { inv ->
            (inv.arguments[0] as SavedSearchEntity).apply { id = UUID.randomUUID() }
        }
        mvc.post("/saved-searches") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
            contentType = MediaType.APPLICATION_JSON
            content = """{"title":"T","query":"q","scopeKind":"folder","scopeId":"$scopeId"}"""
        }.andExpect {
            status { isOk() }
            jsonPath("$.scopeKind") { value("folder") }
            jsonPath("$.scopeId") { value(scopeId.toString()) }
        }
    }

    @Test
    fun createSavedSearchUnknownScopeFallsBackToAll() {
        val uid = UUID.randomUUID()
        stubAuth(uid)
        whenever(savedSearches.save(any<SavedSearchEntity>())).thenAnswer { inv ->
            (inv.arguments[0] as SavedSearchEntity).apply { id = UUID.randomUUID() }
        }
        mvc.post("/saved-searches") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
            contentType = MediaType.APPLICATION_JSON
            content = """{"title":"T","query":"q","scopeKind":"nope","scopeId":"${UUID.randomUUID()}"}"""
        }.andExpect {
            status { isOk() }
            jsonPath("$.scopeKind") { value("all") }
        }
        verify(savedSearches).save(
            org.mockito.kotlin.check<SavedSearchEntity> {
                assert(it.scopeKind == "all")
                assert(it.scopeId == null)
            },
        )
    }

    @Test
    fun createSavedSearchRejectsInvalidScopeId() {
        stubAuth(UUID.randomUUID())
        mvc.post("/saved-searches") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
            contentType = MediaType.APPLICATION_JSON
            content = """{"title":"T","scopeKind":"folder","scopeId":"not-a-uuid"}"""
        }.andExpect { status { isBadRequest() } }
    }

    @Test
    fun updateSavedSearchRejectsInvalidId() {
        stubAuth(UUID.randomUUID())
        mvc.put("/saved-searches/not-a-uuid") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
            contentType = MediaType.APPLICATION_JSON
            content = """{"title":"T"}"""
        }.andExpect { status { isBadRequest() } }
    }

    @Test
    fun updateSavedSearchMissingAnswersNotFound() {
        val uid = UUID.randomUUID()
        val id = UUID.randomUUID()
        stubAuth(uid)
        whenever(savedSearches.findByUserIdAndId(uid, id)).thenReturn(null)
        mvc.put("/saved-searches/$id") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
            contentType = MediaType.APPLICATION_JSON
            content = """{"title":"T"}"""
        }.andExpect { status { isNotFound() } }
    }

    @Test
    fun updateSavedSearchAppliesFeedScope() {
        val uid = UUID.randomUUID()
        val id = UUID.randomUUID()
        val scopeId = UUID.randomUUID()
        stubAuth(uid)
        val row = SavedSearchEntity(id = id, userId = uid, title = "Old", query = "q")
        whenever(savedSearches.findByUserIdAndId(uid, id)).thenReturn(row)
        whenever(savedSearches.save(any<SavedSearchEntity>())).thenAnswer { it.arguments[0] }
        mvc.put("/saved-searches/$id") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
            contentType = MediaType.APPLICATION_JSON
            content = """{"scopeKind":"feed","scopeId":"$scopeId"}"""
        }.andExpect {
            status { isOk() }
            jsonPath("$.scopeKind") { value("feed") }
        }
        assert(row.scopeKind == "feed")
        assert(row.scopeId == scopeId)
    }

    @Test
    fun updateSavedSearchScopeIdOnly() {
        val uid = UUID.randomUUID()
        val id = UUID.randomUUID()
        val scopeId = UUID.randomUUID()
        stubAuth(uid)
        val row = SavedSearchEntity(id = id, userId = uid, title = "Old", query = "q")
        whenever(savedSearches.findByUserIdAndId(uid, id)).thenReturn(row)
        whenever(savedSearches.save(any<SavedSearchEntity>())).thenAnswer { it.arguments[0] }
        mvc.put("/saved-searches/$id") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
            contentType = MediaType.APPLICATION_JSON
            content = """{"scopeId":"$scopeId"}"""
        }.andExpect { status { isOk() } }
        assert(row.scopeId == scopeId)
    }

    @Test
    fun updateSavedSearchRejectsInvalidScopeId() {
        val uid = UUID.randomUUID()
        val id = UUID.randomUUID()
        stubAuth(uid)
        whenever(savedSearches.findByUserIdAndId(uid, id))
            .thenReturn(SavedSearchEntity(id = id, userId = uid, title = "Old", query = "q"))
        mvc.put("/saved-searches/$id") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
            contentType = MediaType.APPLICATION_JSON
            content = """{"scopeId":"not-a-uuid"}"""
        }.andExpect { status { isBadRequest() } }
    }

    @Test
    fun deleteSavedSearchRejectsInvalidId() {
        stubAuth(UUID.randomUUID())
        mvc.delete("/saved-searches/not-a-uuid") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
        }.andExpect { status { isBadRequest() } }
    }

    @Test
    fun deleteSavedSearchMissingIsIdempotent() {
        val uid = UUID.randomUUID()
        val id = UUID.randomUUID()
        stubAuth(uid)
        whenever(savedSearches.findByUserIdAndId(uid, id)).thenReturn(null)
        mvc.delete("/saved-searches/$id") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
        }.andExpect { status { isOk() } }
        verify(savedSearches, org.mockito.kotlin.never()).delete(any())
    }

    @Test
    fun reorderSavedSearchesRequiresIds() {
        stubAuth(UUID.randomUUID())
        mvc.post("/saved-searches/reorder") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
            contentType = MediaType.APPLICATION_JSON
            content = """{}"""
        }.andExpect { status { isBadRequest() } }
    }

    @Test
    fun reorderSavedSearchesIgnoresInvalidIds() {
        stubAuth(UUID.randomUUID())
        mvc.post("/saved-searches/reorder") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
            contentType = MediaType.APPLICATION_JSON
            content = """{"ids":["not-a-uuid"]}"""
        }.andExpect { status { isOk() } }
        verify(savedSearches, org.mockito.kotlin.never()).saveAll(any<List<SavedSearchEntity>>())
    }
}
