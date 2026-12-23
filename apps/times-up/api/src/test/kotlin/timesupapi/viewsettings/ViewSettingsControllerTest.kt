package timesupapi.viewsettings

import org.junit.jupiter.api.Test
import org.mockito.kotlin.any
import org.mockito.kotlin.whenever
import org.springframework.http.MediaType
import org.springframework.security.oauth2.jwt.Jwt
import org.springframework.test.web.servlet.get
import org.springframework.test.web.servlet.put
import timesupapi.feeds.UserEntity
import timesupapi.platform.WebSliceTestBase
import java.util.UUID

class ViewSettingsControllerTest : WebSliceTestBase() {
    private fun auth(uid: UUID) {
        val jwt = Jwt.withTokenValue("tok").header("alg", "RS256").claim("sub", "u1")
            .claim("preferred_username", "u1").claim("aud", listOf("times-up")).build()
        whenever(decoder.decode(any())).thenReturn(jwt)
        whenever(users.findBySubject("u1")).thenReturn(UserEntity(id = uid, subject = "u1"))
    }

    @Test
    fun requiresAuth() {
        mvc.get("/view-settings") { header("X-Api-Version", "1") }
            .andExpect { status { isUnauthorized() } }
    }

    @Test
    fun listsTheDocument() {
        auth(UUID.randomUUID())
        whenever(viewSettingsService.load(any())).thenReturn(mapOf("all" to mapOf("sort" to "hot")))
        mvc.get("/view-settings") {
            header("Authorization", "Bearer t")
            header("X-Api-Version", "1")
        }.andExpect {
            status { isOk() }
            jsonPath("$.settings.all.sort") { value("hot") }
        }
    }

    @Test
    fun savesAPatch() {
        auth(UUID.randomUUID())
        whenever(viewSettingsService.save(any(), any())).thenReturn(mapOf("all" to mapOf("sort" to "newest")))
        mvc.put("/view-settings") {
            header("Authorization", "Bearer t")
            header("X-Api-Version", "1")
            contentType = MediaType.APPLICATION_JSON
            content = """{"settings":{"all":{"sort":"newest"}}}"""
        }.andExpect {
            status { isOk() }
            jsonPath("$.settings.all.sort") { value("newest") }
        }
    }
}
