package timesupapi.boards

import org.junit.jupiter.api.Test
import org.mockito.kotlin.any
import org.mockito.kotlin.never
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest
import org.springframework.context.annotation.Import
import org.springframework.security.oauth2.jwt.Jwt
import org.springframework.security.oauth2.jwt.JwtDecoder
import org.springframework.test.context.bean.override.mockito.MockitoBean
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.delete
import org.springframework.test.web.servlet.get
import org.springframework.test.web.servlet.post
import timesupapi.feeds.UserEntity
import timesupapi.feeds.UserRepo
import timesupapi.platform.IdentityUser
import timesupapi.platform.RequestIdFilter
import timesupapi.platform.SecurityConfig
import java.time.Instant
import java.util.UUID
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

private fun shareJwt(sub: String): Jwt = Jwt.withTokenValue("tok")
    .header("alg", "RS256")
    .claim("sub", sub)
    .claim("preferred_username", "alice")
    .claim("aud", listOf("times-up"))
    .build()

@WebMvcTest(BoardController::class, BoardShareController::class)
@Import(SecurityConfig::class, RequestIdFilter::class, IdentityUser::class)
class BoardShareControllerTest {
    @Autowired lateinit var mvc: MockMvc

    @MockitoBean lateinit var decoder: JwtDecoder

    @MockitoBean lateinit var users: UserRepo

    @MockitoBean lateinit var boards: BoardRepo

    @MockitoBean lateinit var entries: BoardEntryRepo

    private val uid = UUID.randomUUID()
    private val boardId = UUID.randomUUID()

    private fun auth() {
        whenever(decoder.decode(any())).thenReturn(shareJwt("u1"))
        whenever(users.findBySubject("u1")).thenReturn(
            UserEntity(id = uid, label = "identity", subject = "u1", username = "alice"),
        )
    }

    private fun board(token: String? = null) = BoardEntity(id = boardId, userId = uid, title = "B", shareToken = token)

    private fun ownedBoard(token: String? = null) {
        whenever(boards.findByUserIdAndId(uid, boardId)).thenReturn(board(token))
    }

    private fun entry() = BoardEntryEntity(
        id = UUID.randomUUID(),
        boardId = boardId,
        articleId = "a1",
        title = "T",
        addedAt = Instant.ofEpochMilli(1000),
        sortOrder = 0,
    )

    private fun tokenOf(body: String): String? = Regex(""""token":"([0-9a-f]{32})"""").find(body)?.groupValues?.get(1)

    @Test
    fun mintShareToken() {
        auth()
        ownedBoard()
        whenever(boards.saveAndFlush(any<BoardEntity>())).thenAnswer { it.arguments[0] }
        val res = mvc.post("/boards/$boardId/share") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
        }.andReturn().response
        assertEquals(200, res.status)
        assertNotNull(tokenOf(res.contentAsString))
    }

    @Test
    fun shareIsIdempotent() {
        auth()
        ownedBoard("abc123abc123abc123abc123abc12345")
        val res = mvc.post("/boards/$boardId/share") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
        }.andReturn().response
        assertEquals(200, res.status)
        assertTrue(res.contentAsString.contains("abc123abc123abc123abc123abc12345"))
        verify(boards, never()).saveAndFlush(any())
    }

    @Test
    fun shareRequiresOwnership() {
        auth()
        whenever(boards.findByUserIdAndId(uid, boardId)).thenReturn(null)
        mvc.post("/boards/$boardId/share") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
        }.andExpect { status { isNotFound() } }
    }

    @Test
    fun shareRequiresAuth() {
        mvc.post("/boards/$boardId/share") {
            header("X-Api-Version", "1")
        }.andExpect { status { isUnauthorized() } }
    }

    @Test
    fun revokeClearsToken() {
        auth()
        ownedBoard("abc123abc123abc123abc123abc12345")
        whenever(boards.save(any<BoardEntity>())).thenAnswer { it.arguments[0] }
        val res = mvc.delete("/boards/$boardId/share") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
        }.andReturn().response
        assertEquals(200, res.status)
        assertTrue(res.contentAsString.contains("\"shared\":false"))
    }

    @Test
    fun revokeRequiresAuth() {
        mvc.delete("/boards/$boardId/share") {
            header("X-Api-Version", "1")
        }.andExpect { status { isUnauthorized() } }
    }

    @Test
    fun listShowsSharedFlag() {
        auth()
        whenever(boards.findByUserIdOrderBySortOrderAscCreatedAtAsc(uid)).thenReturn(listOf(board("t")))
        mvc.get("/boards") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
        }.andExpect {
            status { isOk() }
            jsonPath("$.items[0].shared") { value(true) }
        }
    }

    @Test
    fun publicFetchNeedsNoAuth() {
        whenever(boards.findByShareToken("pubtoken")).thenReturn(board("pubtoken"))
        whenever(entries.findByBoardIdOrderBySortOrderAscAddedAtAsc(boardId)).thenReturn(listOf(entry()))
        mvc.get("/boards/shared/pubtoken") {
            header("X-Api-Version", "1")
        }.andExpect {
            status { isOk() }
            jsonPath("$.title") { value("B") }
            jsonPath("$.entries[0].title") { value("T") }
        }
    }

    @Test
    fun publicFetchUnknownTokenIs404() {
        whenever(boards.findByShareToken("nope")).thenReturn(null)
        mvc.get("/boards/shared/nope") {
            header("X-Api-Version", "1")
        }.andExpect { status { isNotFound() } }
    }
}
