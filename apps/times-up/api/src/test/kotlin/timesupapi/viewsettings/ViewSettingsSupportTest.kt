package timesupapi.viewsettings

import timesupapi.platform.ApiException
import java.util.UUID
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

class ViewSettingsSupportTest {
    private val folder: UUID = UUID.randomUUID()

    @Test
    fun parsesViewKeys() {
        assertEquals(ViewKey("all", ""), parseViewKey("all"))
        assertEquals(ViewKey("default", ""), parseViewKey("default"))
        assertEquals("default", storageKeyOf("default", ""))
        assertEquals(ViewKey("folder", folder.toString()), parseViewKey("folder:" + folder.toString().uppercase()))
        assertEquals(ViewKey("saved-search", folder.toString()), parseViewKey("saved-search:" + folder))
        assertFailsWith<ApiException> { parseViewKey("folder:nope") }
        assertFailsWith<ApiException> { parseViewKey("unknown:1") }
        assertFailsWith<ApiException> { parseViewKey("saved-search:abc") }
    }

    @Test
    fun mergeIsAPatchWithNullRemoving() {
        val merged = mergeViewSettings(
            mapOf("sort" to "hot", "pageSize" to 50),
            mapOf("sort" to "newest", "pageSize" to null, "cards" to 4),
        )
        assertEquals<Map<String, Any?>>(mapOf("sort" to "newest", "cards" to 4), merged)
    }

    @Test
    fun validatesKnownFieldsAndKeepsUnknownOnes() {
        validateViewSettings(
            mapOf(
                "listView" to "cards",
                "density" to "compact",
                "sort" to "need",
                "pageSize" to 100,
                "maxCardCols" to 6,
                "unreadOnly" to true,
                "futureSetting" to mapOf("nested" to true),
            ),
        )
        assertFailsWith<ApiException> { validateViewSettings(mapOf("listView" to "grid")) }
        assertFailsWith<ApiException> { validateViewSettings(mapOf("density" to "roomy")) }
        assertFailsWith<ApiException> { validateViewSettings(mapOf("sort" to "sideways")) }
        assertFailsWith<ApiException> { validateViewSettings(mapOf("pageSize" to 0)) }
        assertFailsWith<ApiException> { validateViewSettings(mapOf("pageSize" to 12.5)) }
        assertFailsWith<ApiException> { validateViewSettings(mapOf("maxCardCols" to 7)) }
        assertFailsWith<ApiException> { validateViewSettings(mapOf("unreadOnly" to "yes")) }
    }
}
