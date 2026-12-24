package timesupapi.settings
import org.junit.jupiter.api.Test
import org.mockito.kotlin.any
import org.mockito.kotlin.argumentCaptor
import org.mockito.kotlin.never
import org.mockito.kotlin.times
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import org.springframework.http.MediaType
import org.springframework.security.oauth2.jwt.Jwt
import org.springframework.test.web.servlet.get
import org.springframework.test.web.servlet.put
import timesupapi.feeds.UserEntity
import timesupapi.platform.WebSliceTestBase
import java.util.UUID
import kotlin.test.assertTrue

private fun settingsJwt(sub: String): Jwt = Jwt.withTokenValue("tok")
    .header("alg", "RS256")
    .claim("sub", sub)
    .claim("preferred_username", "alice")
    .claim("aud", listOf("times-up"))
    .build()

class SettingsControllerTest : WebSliceTestBase() {
    private val uid = UUID.randomUUID()

    private fun auth() {
        whenever(decoder.decode(any())).thenReturn(settingsJwt("u1"))
        whenever(users.findBySubject("u1")).thenReturn(
            UserEntity(id = uid, label = "identity", subject = "u1", username = "alice"),
        )
    }

    private fun row(key: String, value: String): UserSettingEntity = UserSettingEntity(
        id = UUID.randomUUID(),
        userId = uid,
        settingKey = key,
        value = value,
    )

    @Test
    fun getEmptySettingsForNewUsers() {
        auth()
        whenever(settings.findByUserId(uid)).thenReturn(emptyList())
        mvc.get("/settings") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
        }.andExpect {
            status { isOk() }
            jsonPath("$.settings") { isMap() }
        }
    }

    @Test
    fun getReturnsStoredSettings() {
        auth()
        whenever(settings.findByUserId(uid)).thenReturn(
            listOf(row("feed-sort", """"unread""""), row("views-order", """["today","all"]""")),
        )
        mvc.get("/settings") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
        }.andExpect {
            status { isOk() }
            jsonPath("$.settings.feed-sort") { value("unread") }
            jsonPath("$.settings.views-order[0]") { value("today") }
        }
    }

    @Test
    fun putUpsertsAndReturnsMergedMap() {
        auth()
        whenever(settings.findByUserId(uid)).thenReturn(listOf(row("feed-sort", "\"alpha\"")))
        whenever(settings.save(any<UserSettingEntity>())).thenAnswer { it.arguments[0] }
        mvc.put("/settings") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
            contentType = MediaType.APPLICATION_JSON
            content = """{"settings":{"feed-sort":"unread","views-order":["all"]}}"""
        }.andExpect {
            status { isOk() }
            jsonPath("$.settings.feed-sort") { value("unread") }
        }
        val saved = argumentCaptor<UserSettingEntity>()
        verify(settings, times(2)).save(saved.capture())
        assertTrue(saved.allValues.any { it.settingKey == "views-order" && it.userId == uid })
        assertTrue(saved.allValues.any { it.settingKey == "feed-sort" && it.userId == uid })
    }

    @Test
    fun putPersistsSidebarRowVisibility() {
        auth()
        whenever(settings.findByUserId(uid)).thenReturn(emptyList())
        whenever(settings.save(any<UserSettingEntity>())).thenAnswer { it.arguments[0] }
        mvc.put("/settings") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
            contentType = MediaType.APPLICATION_JSON
            content = """{"settings":{"sidebar-sections":{"today":false,"feed:fd1":false,"folder:f1":false}}}"""
        }.andExpect { status { isOk() } }
        val saved = argumentCaptor<UserSettingEntity>()
        verify(settings).save(saved.capture())
        assertTrue(
            saved.allValues.any {
                it.settingKey == "sidebar-sections" &&
                    it.userId == uid &&
                    it.value.contains("\"feed:fd1\":false")
            },
        )
    }

    @Test
    fun putRejectsUnknownKeys() {
        auth()
        mvc.put("/settings") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
            contentType = MediaType.APPLICATION_JSON
            content = """{"settings":{"sidebar-width":280}}"""
        }.andExpect { status { isBadRequest() } }
        verify(settings, never()).save(any())
    }

    @Test
    fun putRequiresSettingsObject() {
        auth()
        mvc.put("/settings") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
            contentType = MediaType.APPLICATION_JSON
            content = """{}"""
        }.andExpect { status { isBadRequest() } }
    }

    @Test
    fun putNullDeletesTheKey() {
        auth()
        val existing = row("views-order", "[\"all\"]")
        whenever(settings.findByUserId(uid)).thenReturn(listOf(existing))
        whenever(settings.findByUserIdAndSettingKey(uid, "views-order")).thenReturn(existing)
        mvc.put("/settings") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
            contentType = MediaType.APPLICATION_JSON
            content = """{"settings":{"views-order":null}}"""
        }.andExpect { status { isOk() } }
        verify(settings).delete(existing)
    }

    @Test
    fun getSkipsCorruptRows() {
        auth()
        whenever(settings.findByUserId(uid)).thenReturn(
            listOf(row("feed-sort", "\"alpha\""), row("views-order", "not json{{{")),
        )
        mvc.get("/settings") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
        }.andExpect {
            status { isOk() }
            jsonPath("$.settings.feed-sort") { value("alpha") }
            jsonPath("$.settings.views-order") { doesNotExist() }
        }
    }
}
