package timesupapi.viewsettings

import com.fasterxml.jackson.databind.ObjectMapper
import org.mockito.kotlin.eq
import org.mockito.kotlin.mock
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import timesupapi.platform.ApiException
import java.util.UUID
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

class ViewSettingsServiceTest {
    private val userId: UUID = UUID.randomUUID()
    private val repo: ViewSettingRepo = mock()
    private val service = ViewSettingsService(repo, ObjectMapper())

    @Test
    fun createsARowWithAnAtomicUpsert() {
        service.save(userId, mapOf("all" to mapOf("listView" to "cards")))
        verify(repo).upsertPatch(eq(userId), eq("all"), eq(""), eq("""{"listView":"cards"}"""), eq("[]"))
    }

    @Test
    fun mergesUpsertsAndNullDeletesInOneStatement() {
        val id = UUID.randomUUID()
        service.save(userId, mapOf("folder:$id" to mapOf("sort" to "newest", "cards" to null)))
        verify(repo).upsertPatch(
            eq(userId),
            eq("folder"),
            eq(id.toString()),
            eq("""{"sort":"newest"}"""),
            eq("""["cards"]"""),
        )
    }

    @Test
    fun nullDeletesTheRow() {
        val id = UUID.randomUUID()
        service.save(userId, mapOf("folder:$id" to null))
        verify(repo).deleteByUserIdAndViewKindAndViewId(userId, "folder", id.toString())
    }

    @Test
    fun removalsWithoutUpsertsDoNotInsertARow() {
        val id = UUID.randomUUID()
        service.save(userId, mapOf("folder:$id" to mapOf("sort" to null)))
        verify(repo).removeFields(userId, "folder", id.toString(), """["sort"]""")
        verify(repo).deleteIfEmpty(userId, "folder", id.toString())
    }

    @Test
    fun oversizedDocumentsAreRejected() {
        val big = mapOf("all" to mapOf("blob" to "x".repeat(MAX_VIEW_SETTING_CHARS)))
        assertFailsWith<ApiException> { service.save(userId, big) }
    }

    @Test
    fun loadMapsRowsToStorageKeys() {
        val folder = UUID.randomUUID()
        whenever(repo.findByUserId(userId)).thenReturn(
            listOf(
                ViewSettingEntity(
                    userId = userId,
                    viewKind = "folder",
                    viewId = folder.toString(),
                    settings = mutableMapOf("sort" to "hot"),
                ),
                ViewSettingEntity(
                    userId = userId,
                    viewKind = "all",
                    viewId = "",
                    settings = mutableMapOf("sort" to "need"),
                ),
            ),
        )
        val loaded = service.load(userId)
        assertEquals("hot", loaded.getValue("folder:$folder")["sort"])
        assertEquals("need", loaded.getValue("all")["sort"])
    }
}
