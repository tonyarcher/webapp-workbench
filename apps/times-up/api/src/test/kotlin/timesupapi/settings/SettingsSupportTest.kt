package timesupapi.settings
import com.fasterxml.jackson.databind.ObjectMapper
import org.springframework.http.HttpStatus
import timesupapi.platform.ApiException
import java.util.UUID
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue

private const val EXPECTED_SETTING_COUNT = 5

class SettingsSupportTest {
    private val mapper = ObjectMapper()

    @Test
    fun unknownKeysRejected() {
        val err = assertFailsWith<ApiException> {
            validateSettingsInput(mapOf("sidebar-width" to 280), mapper)
        }
        assertEquals(HttpStatus.BAD_REQUEST, err.status)
    }

    @Test
    fun beatsKeyAccepted() {
        val validated = validateSettingsInput(
            mapOf(
                "beats" to mapOf(
                    "beats" to listOf(
                        mapOf("id" to "b1", "name" to "Hardware", "folderIds" to listOf("f1")),
                    ),
                    "activeBeatId" to "b1",
                ),
            ),
            mapper,
        )
        assertTrue(validated.upserts.containsKey("beats"))
        assertTrue(validated.deletes.isEmpty())
    }

    @Test
    fun everyCollectedKeyIsAccepted() {
        // briefing-schedule is collected by the client on every push; when the
        // server forgot it, the whole settings PUT failed with 400 and nothing
        // synced (hide-read looked stuck).
        val validated = validateSettingsInput(
            mapOf(
                "briefing-schedule" to mapOf("enabled" to false),
                "view-settings" to mapOf("folder:f1" to mapOf("sort" to "newest")),
                "default-view-settings" to mapOf("listView" to "cards"),
                "sidebar-sections" to mapOf(
                    "today" to false,
                    "folder:f1" to false,
                    "feed:fd1" to false,
                    "saved-search:s1" to false,
                    "interesting-folder:f1" to false,
                    "beats" to false,
                ),
                "interesting-unread-only" to true,
            ),
            mapper,
        )
        assertEquals(EXPECTED_SETTING_COUNT, validated.upserts.size)
    }

    @Test
    fun sidebarRowVisibilityKeysAccepted() {
        val validated = validateSettingsInput(
            mapOf(
                "sidebar-sections" to mapOf(
                    "today" to false,
                    "folder:f1" to false,
                    "feed:fd1" to false,
                    "saved-search:s1" to false,
                    "interesting-folder:f1" to false,
                ),
            ),
            mapper,
        )
        val json = validated.upserts["sidebar-sections"]
        assertTrue(json != null)
        assertTrue(json.contains("\"folder:f1\":false"))
        assertTrue(json.contains("\"feed:fd1\":false"))
    }

    @Test
    fun explicitNullDeletes() {
        val validated = validateSettingsInput(mapOf("views-order" to null), mapper)
        assertEquals(setOf("views-order"), validated.deletes)
        assertTrue(validated.upserts.isEmpty())
    }

    @Test
    fun valuesCanonicalizedToJson() {
        val validated = validateSettingsInput(
            mapOf("feed-sort" to "unread", "interesting-shadow" to mapOf("f1" to true)),
            mapper,
        )
        assertEquals("\"unread\"", validated.upserts["feed-sort"])
        assertEquals("{\"f1\":true}", validated.upserts["interesting-shadow"])
        assertTrue(validated.deletes.isEmpty())
    }

    @Test
    fun oversizedValuesRejected() {
        val big = "x".repeat(MAX_SETTING_VALUE_CHARS)
        assertFailsWith<ApiException> {
            validateSettingsInput(mapOf("views-order" to big), mapper)
        }
    }

    @Test
    fun emptyInputValidatesToNothing() {
        val validated = validateSettingsInput(emptyMap(), mapper)
        assertTrue(validated.upserts.isEmpty())
        assertTrue(validated.deletes.isEmpty())
    }

    @Test
    fun storedRowsParseBackToObjects() {
        val rows = listOf(
            UserSettingEntity(userId = UUID.randomUUID(), settingKey = "feed-sort", value = "\"alpha\""),
            UserSettingEntity(userId = UUID.randomUUID(), settingKey = "views-order", value = "[\"all\"]"),
        )
        val parsed = parseStoredSettings(rows, mapper)
        assertEquals("alpha", parsed["feed-sort"])
        assertEquals(listOf("all"), parsed["views-order"])
    }

    @Test
    fun corruptStoredRowsSkipped() {
        val rows = listOf(
            UserSettingEntity(userId = UUID.randomUUID(), settingKey = "feed-sort", value = "\"alpha\""),
            UserSettingEntity(userId = UUID.randomUUID(), settingKey = "views-order", value = "not json{{{"),
        )
        val parsed = parseStoredSettings(rows, mapper)
        assertEquals(mapOf("feed-sort" to "alpha"), parsed)
    }
}
