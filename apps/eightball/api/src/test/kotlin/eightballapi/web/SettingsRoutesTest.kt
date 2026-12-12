package eightballapi.web

import eightballapi.persist.UserEntity
import eightballapi.persist.UserRepo
import eightballapi.persist.UserSettingsEntity
import eightballapi.persist.UserSettingsRepo
import org.junit.jupiter.api.Test
import org.mockito.kotlin.any
import org.mockito.kotlin.whenever
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest
import org.springframework.context.annotation.Import
import org.springframework.dao.DataIntegrityViolationException
import org.springframework.http.MediaType
import org.springframework.security.oauth2.jwt.Jwt
import org.springframework.security.oauth2.jwt.JwtDecoder
import org.springframework.test.context.bean.override.mockito.MockitoBean
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.get
import org.springframework.test.web.servlet.put
import java.time.Instant
import java.util.UUID
import kotlin.test.assertEquals
import kotlin.test.assertTrue

@WebMvcTest(SettingsController::class, MeController::class, CapabilitiesController::class)
@Import(SecurityConfig::class, IdentityUser::class)
class SettingsRoutesTest {
    @Autowired
    lateinit var mvc: MockMvc

    @MockitoBean
    lateinit var decoder: JwtDecoder

    @MockitoBean
    lateinit var users: UserRepo

    @MockitoBean
    lateinit var settingsRepo: UserSettingsRepo

    private val uid: UUID = UUID.fromString("11111111-1111-1111-1111-111111111111")

    private fun auth() {
        whenever(decoder.decode(any())).thenReturn(
            Jwt.withTokenValue("tok")
                .header("alg", "ES256")
                .claim("sub", "u1")
                .claim("preferred_username", "alice")
                .claim("aud", listOf("eightball"))
                .build(),
        )
        whenever(users.findBySubject("u1")).thenReturn(
            UserEntity(id = uid, subject = "u1", username = "alice", lastSeenAt = Instant.now()),
        )
    }

    @Test
    fun getSettingsWhenAbsentReturnsNulls() {
        auth()
        whenever(settingsRepo.findByUserId(uid)).thenReturn(null)
        val res = mvc.get("/api/v1/settings") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer t")
        }.andReturn()
        assertEquals(200, res.response.status)
        assertEquals("{}", res.response.contentAsString)
    }

    @Test
    fun putThenGetRoundTripsSettings() {
        auth()
        var stored: UserSettingsEntity? = null
        whenever(settingsRepo.findByUserId(uid)).thenAnswer { stored }
        whenever(settingsRepo.save(any<UserSettingsEntity>())).thenAnswer {
            stored = it.getArgument(0)
            stored
        }
        val put = mvc.put("/api/v1/settings") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer t")
            contentType = MediaType.APPLICATION_JSON
            content = """{"settings":{"theme":"dark"}}"""
        }.andReturn()
        assertEquals(200, put.response.status)
        assertTrue(put.response.contentAsString.contains("dark"))
        val get = mvc.get("/api/v1/settings") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer t")
        }.andReturn()
        assertEquals(200, get.response.status)
        assertTrue(get.response.contentAsString.contains("theme") && get.response.contentAsString.contains("dark"))
    }

    @Test
    fun putNonObjectSettingsIs400() {
        auth()
        val res = mvc.put("/api/v1/settings") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer t")
            contentType = MediaType.APPLICATION_JSON
            content = """{"settings":[1,2]}"""
        }.andReturn()
        assertEquals(400, res.response.status)
    }

    @Test
    fun putRaceRecoversOntoExistingRow() {
        auth()
        val existing = UserSettingsEntity(userId = uid, settingsJson = "{}", updatedAt = Instant.now())
        whenever(settingsRepo.findByUserId(uid)).thenReturn(null, existing)
        whenever(settingsRepo.save(any<UserSettingsEntity>()))
            .thenThrow(DataIntegrityViolationException("dup"))
            .thenAnswer { it.getArgument(0) }
        val res = mvc.put("/api/v1/settings") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer t")
            contentType = MediaType.APPLICATION_JSON
            content = """{"settings":{"theme":"light"}}"""
        }.andReturn()
        assertEquals(200, res.response.status)
        assertTrue(res.response.contentAsString.contains("light"))
    }

    @Test
    fun missingVersionHeaderIs404() {
        auth()
        val res = mvc.get("/api/v1/settings") {
            header("Authorization", "Bearer t")
        }.andReturn()
        assertEquals(404, res.response.status)
    }

    @Test
    fun unauthenticatedIs401() {
        val res = mvc.get("/api/v1/settings") {
            header("X-Api-Version", "1")
        }.andReturn()
        assertEquals(401, res.response.status)
    }

    @Test
    fun meReturnsIdentity() {
        auth()
        val res = mvc.get("/api/v1/me") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer t")
        }.andReturn()
        assertEquals(200, res.response.status)
        assertTrue(res.response.contentAsString.contains("alice"))
        assertTrue(res.response.contentAsString.contains(uid.toString()))
    }

    @Test
    fun capabilitiesPermitAll() {
        val res = mvc.get("/capabilities").andReturn()
        assertEquals(200, res.response.status)
        assertTrue(res.response.contentAsString.contains("eightball-api"))
        assertTrue(res.response.contentAsString.contains("settings-sync"))
    }

    @Test
    fun putRaceWithNoRowAfterConflictIs500() {
        auth()
        whenever(settingsRepo.findByUserId(uid)).thenReturn(null, null)
        whenever(settingsRepo.save(any<UserSettingsEntity>()))
            .thenThrow(DataIntegrityViolationException("dup"))
        val res = mvc.put("/api/v1/settings") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer t")
            contentType = MediaType.APPLICATION_JSON
            content = """{"settings":{"theme":"dark"}}"""
        }.andReturn()
        assertEquals(500, res.response.status)
    }
}
