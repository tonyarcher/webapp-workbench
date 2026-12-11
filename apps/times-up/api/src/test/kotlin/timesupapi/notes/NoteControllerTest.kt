package timesupapi.notes

import org.junit.jupiter.api.Test
import org.mockito.kotlin.any
import org.mockito.kotlin.argumentCaptor
import org.mockito.kotlin.never
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest
import org.springframework.context.annotation.Import
import org.springframework.data.domain.Pageable
import org.springframework.http.MediaType
import org.springframework.security.oauth2.jwt.Jwt
import org.springframework.security.oauth2.jwt.JwtDecoder
import org.springframework.test.context.bean.override.mockito.MockitoBean
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.delete
import org.springframework.test.web.servlet.get
import org.springframework.test.web.servlet.put
import timesupapi.articles.ArticleRepo
import timesupapi.feeds.UserEntity
import timesupapi.feeds.UserRepo
import timesupapi.platform.IdentityUser
import timesupapi.platform.RequestIdFilter
import timesupapi.platform.SecurityConfig
import java.time.Instant
import java.util.UUID
import kotlin.test.assertEquals
import kotlin.test.assertTrue

private fun noteJwt(sub: String): Jwt = Jwt.withTokenValue("tok")
    .header("alg", "RS256")
    .claim("sub", sub)
    .claim("preferred_username", "alice")
    .claim("aud", listOf("times-up"))
    .build()

@WebMvcTest(NoteController::class)
@Import(SecurityConfig::class, RequestIdFilter::class, IdentityUser::class)
class NoteControllerTest {
    @Autowired lateinit var mvc: MockMvc

    @MockitoBean lateinit var decoder: JwtDecoder

    @MockitoBean lateinit var users: UserRepo

    @MockitoBean lateinit var notes: UserNoteRepo

    @MockitoBean lateinit var articles: ArticleRepo

    private val uid = UUID.randomUUID()

    private fun auth() {
        whenever(decoder.decode(any())).thenReturn(noteJwt("u1"))
        whenever(users.findBySubject("u1")).thenReturn(
            UserEntity(id = uid, label = "identity", subject = "u1", username = "alice"),
        )
    }

    private fun authHeaders() = listOf(
        "X-Api-Version" to "1",
        "Authorization" to "Bearer good",
    )

    private fun row(articleId: String, body: String): UserNoteEntity = UserNoteEntity(
        id = UUID.randomUUID(),
        userId = uid,
        articleId = articleId,
        body = body,
        updatedAt = Instant.ofEpochMilli(1_700_000_000_000),
    )

    @Test
    fun getMissingNoteAnswersEmpty() {
        auth()
        whenever(notes.findByUserIdAndArticleId(uid, "a1")).thenReturn(null)

        mvc.get("/notes/a1") {
            authHeaders().forEach { header(it.first, it.second) }
        }.andExpect {
            status { isOk() }
            jsonPath("$.body") { value("") }
            jsonPath("$.updatedAt") { value(0) }
        }
    }

    @Test
    fun getReturnsStoredNote() {
        auth()
        whenever(notes.findByUserIdAndArticleId(uid, "a1")).thenReturn(row("a1", "remember this"))

        mvc.get("/notes/a1") {
            authHeaders().forEach { header(it.first, it.second) }
        }.andExpect {
            status { isOk() }
            jsonPath("$.body") { value("remember this") }
            jsonPath("$.updatedAt") { value(1_700_000_000_000) }
        }
    }

    @Test
    fun putCreatesAndUpdatesNote() {
        auth()
        whenever(notes.findByUserIdAndArticleId(uid, "a1")).thenReturn(null)
        whenever(articles.existsById("a1")).thenReturn(true)
        whenever(notes.save(any<UserNoteEntity>())).thenAnswer { it.arguments[0] }

        mvc.put("/notes/a1") {
            authHeaders().forEach { header(it.first, it.second) }
            contentType = MediaType.APPLICATION_JSON
            content = """{"body":"first draft"}"""
        }.andExpect {
            status { isOk() }
            jsonPath("$.body") { value("first draft") }
        }
        val saved = argumentCaptor<UserNoteEntity>()
        verify(notes).save(saved.capture())
        assertEquals(uid, saved.firstValue.userId)
        assertEquals("a1", saved.firstValue.articleId)
        assertTrue(saved.firstValue.updatedAt.isAfter(Instant.ofEpochMilli(1_700_000_000_000)))
    }

    @Test
    fun putWithStaleBaseAnswersConflict() {
        auth()
        whenever(notes.findByUserIdAndArticleId(uid, "a1")).thenReturn(row("a1", "server newer"))

        mvc.put("/notes/a1") {
            authHeaders().forEach { header(it.first, it.second) }
            contentType = MediaType.APPLICATION_JSON
            content = """{"body":"mine","baseUpdatedAt":1}"""
        }.andExpect { status { isConflict() } }
        verify(notes, never()).save(any())
    }

    @Test
    fun putBlankDeletesExistingNote() {
        auth()
        val existing = row("a1", "old")
        whenever(notes.findByUserIdAndArticleId(uid, "a1")).thenReturn(existing)

        mvc.put("/notes/a1") {
            authHeaders().forEach { header(it.first, it.second) }
            contentType = MediaType.APPLICATION_JSON
            content = """{"body":"  "}"""
        }.andExpect {
            status { isOk() }
            jsonPath("$.body") { value("") }
        }
        verify(notes).delete(existing)
    }

    @Test
    fun putOversizedNoteIsRejected() {
        auth()
        val big = "x".repeat(10_001)

        mvc.put("/notes/a1") {
            authHeaders().forEach { header(it.first, it.second) }
            contentType = MediaType.APPLICATION_JSON
            content = """{"body":"$big"}"""
        }.andExpect { status { isBadRequest() } }
        verify(notes, never()).save(any())
    }

    @Test
    fun deleteRemovesNote() {
        auth()
        val existing = row("a1", "old")
        whenever(notes.findByUserIdAndArticleId(uid, "a1")).thenReturn(existing)

        mvc.delete("/notes/a1") {
            authHeaders().forEach { header(it.first, it.second) }
        }.andExpect { status { isOk() } }
        verify(notes).delete(existing)
    }

    @Test
    fun listReturnsRecentNotes() {
        auth()
        whenever(notes.findByUserIdOrderByUpdatedAtDesc(any(), any<Pageable>())).thenReturn(
            listOf(row("a2", "two"), row("a1", "one")),
        )

        mvc.get("/notes") {
            authHeaders().forEach { header(it.first, it.second) }
        }.andExpect {
            status { isOk() }
            jsonPath("$.items[0].articleId") { value("a2") }
            jsonPath("$.items[1].body") { value("one") }
        }
    }

    @Test
    fun putWithoutBodyIsRejected() {
        auth()

        mvc.put("/notes/a1") {
            authHeaders().forEach { header(it.first, it.second) }
            contentType = MediaType.APPLICATION_JSON
            content = """{}"""
        }.andExpect { status { isBadRequest() } }
        verify(notes, never()).save(any())
    }

    @Test
    fun blankArticleIdIsRejected() {
        auth()

        mvc.get("/notes/%20%20") {
            authHeaders().forEach { header(it.first, it.second) }
        }.andExpect { status { isBadRequest() } }
    }

    @Test
    fun deleteMissingNoteStillOk() {
        auth()
        whenever(notes.findByUserIdAndArticleId(uid, "a1")).thenReturn(null)

        mvc.delete("/notes/a1") {
            authHeaders().forEach { header(it.first, it.second) }
        }.andExpect { status { isOk() } }
        verify(notes, never()).delete(any())
    }

    @Test
    fun putForMissingArticleAnswers404() {
        auth()
        whenever(notes.findByUserIdAndArticleId(uid, "a1")).thenReturn(null)
        whenever(articles.existsById("a1")).thenReturn(false)

        mvc.put("/notes/a1") {
            authHeaders().forEach { header(it.first, it.second) }
            contentType = MediaType.APPLICATION_JSON
            content = """{"body":"orphan"}"""
        }.andExpect { status { isNotFound() } }
        verify(notes, never()).save(any())
    }

    @Test
    fun putWithMatchingBaseSucceeds() {
        auth()
        val existing = row("a1", "old")
        whenever(notes.findByUserIdAndArticleId(uid, "a1")).thenReturn(existing)
        whenever(articles.existsById("a1")).thenReturn(true)
        whenever(notes.save(any<UserNoteEntity>())).thenAnswer { it.arguments[0] }

        mvc.put("/notes/a1") {
            authHeaders().forEach { header(it.first, it.second) }
            contentType = MediaType.APPLICATION_JSON
            content = """{"body":"updated","baseUpdatedAt":1700000000000}"""
        }.andExpect {
            status { isOk() }
            jsonPath("$.body") { value("updated") }
        }
    }
}
