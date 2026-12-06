package timesupapi.boards
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.mockito.kotlin.any
import org.mockito.kotlin.never
import org.mockito.kotlin.verify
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
import org.springframework.test.web.servlet.delete
import org.springframework.test.web.servlet.get
import org.springframework.test.web.servlet.post
import org.springframework.test.web.servlet.put
import timesupapi.articles.ArticleEntity
import timesupapi.articles.ArticleRepo
import timesupapi.feeds.FeedEntity
import timesupapi.feeds.FeedRepo
import timesupapi.feeds.SubscriptionRepo
import timesupapi.feeds.UserEntity
import timesupapi.feeds.UserRepo
import timesupapi.platform.IdentityUser
import timesupapi.platform.RequestIdFilter
import timesupapi.platform.SecurityConfig
import timesupapi.provenance.ArticleEvidenceEntity
import timesupapi.provenance.ArticleEvidenceRepo
import java.time.Instant
import java.util.Optional
import java.util.UUID

private fun pinJwt(sub: String): Jwt = Jwt.withTokenValue("tok")
    .header("alg", "RS256")
    .claim("sub", sub)
    .claim("preferred_username", "alice")
    .claim("aud", listOf("times-up"))
    .build()

@WebMvcTest(BoardEvidenceController::class)
@Import(SecurityConfig::class, RequestIdFilter::class, IdentityUser::class)
class BoardEvidenceControllerTest {
    @Autowired lateinit var mvc: MockMvc

    @MockitoBean lateinit var decoder: JwtDecoder

    @MockitoBean lateinit var users: UserRepo

    @MockitoBean lateinit var boards: BoardRepo

    @MockitoBean lateinit var pins: BoardEvidencePinRepo

    @MockitoBean lateinit var articles: ArticleRepo

    @MockitoBean lateinit var feeds: FeedRepo

    @MockitoBean lateinit var subs: SubscriptionRepo

    @MockitoBean lateinit var evidence: ArticleEvidenceRepo

    @BeforeEach
    fun emptyPins() {
        whenever(pins.findByBoardIdOrderBySortOrderAscAddedAtAsc(any())).thenReturn(emptyList())
    }

    private val uid = UUID.randomUUID()
    private val boardId = UUID.randomUUID()
    private val pinId = UUID.randomUUID()
    private val feedId = UUID.randomUUID()
    private val evidenceId = "ev1"

    private fun auth() {
        whenever(decoder.decode(any())).thenReturn(pinJwt("u1"))
        whenever(users.findBySubject("u1")).thenReturn(
            UserEntity(id = uid, label = "identity", subject = "u1", username = "alice"),
        )
    }

    private fun ownedBoard() {
        whenever(boards.findByUserIdAndId(uid, boardId)).thenReturn(
            BoardEntity(id = boardId, userId = uid, title = "B"),
        )
    }

    private fun art(aid: String = "a1") =
        ArticleEntity(id = aid, feedId = feedId, title = "Article", publishedAt = Instant.ofEpochMilli(1000))

    private fun subscribed() {
        whenever(articles.findById("a1")).thenReturn(Optional.of(art()))
        whenever(subs.findFeedIdsByUserId(uid)).thenReturn(listOf(feedId))
        whenever(feeds.findById(feedId)).thenReturn(
            Optional.of(FeedEntity(id = feedId, xmlUrl = "https://f.example/rss", title = "Feed")),
        )
    }

    private fun slice(aid: String = "a1") = ArticleEvidenceEntity(
        id = evidenceId,
        articleId = aid,
        kind = "quote",
        evidenceText = "A verbatim quote from the article body.",
    )

    private fun pinRow() = BoardEvidencePinEntity(
        id = pinId,
        boardId = boardId,
        articleId = "a1",
        articleTitle = "Article",
        feedTitle = "Feed",
        evidenceId = evidenceId,
        kind = "quote",
        evidenceText = "A verbatim quote from the article body.",
        addedAt = Instant.ofEpochMilli(1000),
        sortOrder = 0,
    )

    @Test
    fun listPins() {
        auth()
        ownedBoard()
        whenever(pins.findByBoardIdOrderBySortOrderAscAddedAtAsc(boardId)).thenReturn(listOf(pinRow()))
        mvc.get("/boards/$boardId/evidence") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
        }
            .andExpect {
                status { isOk() }
                jsonPath("$.items[0].kind") { value("quote") }
                jsonPath("$.items[0].text") { value("A verbatim quote from the article body.") }
            }
    }

    @Test
    fun listUnknownBoard404() {
        auth()
        whenever(boards.findByUserIdAndId(uid, boardId)).thenReturn(null)
        mvc.get("/boards/$boardId/evidence") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
        }
            .andExpect { status { isNotFound() } }
    }

    @Test
    fun pinNewSnapshotsArticleAndFeed() {
        auth()
        ownedBoard()
        subscribed()
        whenever(pins.findByBoardIdAndEvidenceId(boardId, evidenceId)).thenReturn(null)
        whenever(pins.findFirstByBoardIdOrderBySortOrderDesc(boardId)).thenReturn(null)
        whenever(evidence.findById(evidenceId)).thenReturn(Optional.of(slice()))
        whenever(pins.save(any<BoardEvidencePinEntity>())).thenAnswer {
            (it.arguments[0] as BoardEvidencePinEntity).apply { id = pinId }
        }
        mvc.post("/boards/$boardId/evidence") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
            contentType = MediaType.APPLICATION_JSON
            content = """{"articleId":"a1","evidenceId":"$evidenceId"}"""
        }
            .andExpect {
                status { isOk() }
                jsonPath("$.kind") { value("quote") }
                jsonPath("$.articleTitle") { value("Article") }
                jsonPath("$.feedTitle") { value("Feed") }
                jsonPath("$.sortOrder") { value(0) }
            }
    }

    @Test
    fun pinIdempotent() {
        auth()
        ownedBoard()
        whenever(pins.findByBoardIdAndEvidenceId(boardId, evidenceId)).thenReturn(pinRow())
        mvc.post("/boards/$boardId/evidence") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
            contentType = MediaType.APPLICATION_JSON
            content = """{"articleId":"a1","evidenceId":"$evidenceId"}"""
        }
            .andExpect {
                status { isOk() }
                jsonPath("$.id") { value(pinId.toString()) }
            }
        verify(pins, never()).save(any<BoardEvidencePinEntity>())
    }

    @Test
    fun pinEvidenceNotFound404() {
        auth()
        ownedBoard()
        subscribed()
        whenever(pins.findByBoardIdAndEvidenceId(boardId, evidenceId)).thenReturn(null)
        whenever(evidence.findById(evidenceId)).thenReturn(Optional.empty())
        mvc.post("/boards/$boardId/evidence") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
            contentType = MediaType.APPLICATION_JSON
            content = """{"articleId":"a1","evidenceId":"$evidenceId"}"""
        }
            .andExpect { status { isNotFound() } }
    }

    @Test
    fun pinEvidenceForOtherArticle404() {
        auth()
        ownedBoard()
        subscribed()
        whenever(pins.findByBoardIdAndEvidenceId(boardId, evidenceId)).thenReturn(null)
        whenever(evidence.findById(evidenceId)).thenReturn(Optional.of(slice(aid = "other")))
        mvc.post("/boards/$boardId/evidence") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
            contentType = MediaType.APPLICATION_JSON
            content = """{"articleId":"a1","evidenceId":"$evidenceId"}"""
        }
            .andExpect { status { isNotFound() } }
    }

    @Test
    fun pinRequiresEvidenceId() {
        auth()
        ownedBoard()
        mvc.post("/boards/$boardId/evidence") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
            contentType = MediaType.APPLICATION_JSON
            content = """{"articleId":"a1","evidenceId":"  "}"""
        }
            .andExpect { status { isBadRequest() } }
    }

    @Test
    fun removePin() {
        auth()
        ownedBoard()
        mvc.delete("/boards/$boardId/evidence/$pinId") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
        }
            .andExpect { status { isOk() } }
        verify(pins).deleteByBoardIdAndId(boardId, pinId)
    }

    @Test
    fun notePin() {
        auth()
        ownedBoard()
        whenever(pins.findByBoardIdAndId(boardId, pinId)).thenReturn(pinRow())
        whenever(pins.save(any<BoardEvidencePinEntity>())).thenAnswer { it.arguments[0] }
        mvc.put("/boards/$boardId/evidence/$pinId") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
            contentType = MediaType.APPLICATION_JSON
            content = """{"note":"why it matters"}"""
        }
            .andExpect {
                status { isOk() }
                jsonPath("$.note") { value("why it matters") }
            }
    }

    @Test
    fun reorderPins() {
        auth()
        ownedBoard()
        whenever(pins.findByBoardIdAndIdIn(boardId, listOf(pinId))).thenReturn(listOf(pinRow()))
        whenever(pins.saveAll(any<List<BoardEvidencePinEntity>>())).thenAnswer { it.arguments[0] }
        mvc.post("/boards/$boardId/evidence/reorder") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
            contentType = MediaType.APPLICATION_JSON
            content = """{"pinIds":["$pinId"]}"""
        }
            .andExpect { status { isOk() } }
        verify(pins).saveAll(any<List<BoardEvidencePinEntity>>())
    }

    @Test
    fun pinRequiresArticleId() {
        auth()
        ownedBoard()
        mvc.post("/boards/$boardId/evidence") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
            contentType = MediaType.APPLICATION_JSON
            content = """{"articleId":" ","evidenceId":"$evidenceId"}"""
        }
            .andExpect { status { isBadRequest() } }
    }

    @Test
    fun pinUnsubscribedArticle404() {
        auth()
        ownedBoard()
        whenever(pins.findByBoardIdAndEvidenceId(boardId, evidenceId)).thenReturn(null)
        whenever(articles.findById("a1")).thenReturn(Optional.of(art()))
        whenever(subs.findFeedIdsByUserId(uid)).thenReturn(emptyList())
        mvc.post("/boards/$boardId/evidence") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
            contentType = MediaType.APPLICATION_JSON
            content = """{"articleId":"a1","evidenceId":"$evidenceId"}"""
        }
            .andExpect { status { isNotFound() } }
    }

    @Test
    fun removePinInvalidId400() {
        auth()
        ownedBoard()
        mvc.delete("/boards/$boardId/evidence/not-a-uuid") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
        }
            .andExpect { status { isBadRequest() } }
    }

    @Test
    fun notePinNotFound404() {
        auth()
        ownedBoard()
        whenever(pins.findByBoardIdAndId(boardId, pinId)).thenReturn(null)
        mvc.put("/boards/$boardId/evidence/$pinId") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
            contentType = MediaType.APPLICATION_JSON
            content = """{"note":"x"}"""
        }
            .andExpect { status { isNotFound() } }
    }

    @Test
    fun reorderRequiresPinIds() {
        auth()
        ownedBoard()
        mvc.post("/boards/$boardId/evidence/reorder") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
            contentType = MediaType.APPLICATION_JSON
            content = """{}"""
        }
            .andExpect { status { isBadRequest() } }
    }

    @Test
    fun reorderEmptyIsOk() {
        auth()
        ownedBoard()
        mvc.post("/boards/$boardId/evidence/reorder") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
            contentType = MediaType.APPLICATION_JSON
            content = """{"pinIds":[]}"""
        }
            .andExpect { status { isOk() } }
        verify(pins, never()).saveAll(any<List<BoardEvidencePinEntity>>())
    }

    @Test
    fun pinRaceReturnsExisting() {
        auth()
        ownedBoard()
        subscribed()
        whenever(pins.findByBoardIdAndEvidenceId(boardId, evidenceId)).thenReturn(null, pinRow())
        whenever(pins.findFirstByBoardIdOrderBySortOrderDesc(boardId)).thenReturn(null)
        whenever(evidence.findById(evidenceId)).thenReturn(Optional.of(slice()))
        whenever(pins.save(any<BoardEvidencePinEntity>()))
            .thenThrow(DataIntegrityViolationException::class.java)
        mvc.post("/boards/$boardId/evidence") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
            contentType = MediaType.APPLICATION_JSON
            content = """{"articleId":"a1","evidenceId":"$evidenceId"}"""
        }
            .andExpect {
                status { isOk() }
                jsonPath("$.id") { value(pinId.toString()) }
            }
    }

    @Test
    fun pinRaceStillMissing409() {
        auth()
        ownedBoard()
        subscribed()
        whenever(pins.findByBoardIdAndEvidenceId(boardId, evidenceId)).thenReturn(null)
        whenever(pins.findFirstByBoardIdOrderBySortOrderDesc(boardId)).thenReturn(null)
        whenever(evidence.findById(evidenceId)).thenReturn(Optional.of(slice()))
        whenever(pins.save(any<BoardEvidencePinEntity>()))
            .thenThrow(DataIntegrityViolationException::class.java)
        mvc.post("/boards/$boardId/evidence") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
            contentType = MediaType.APPLICATION_JSON
            content = """{"articleId":"a1","evidenceId":"$evidenceId"}"""
        }
            .andExpect { status { isConflict() } }
    }

    @Test
    fun pinSucceedsWhenFeedMissing() {
        auth()
        ownedBoard()
        subscribed()
        whenever(feeds.findById(feedId)).thenReturn(Optional.empty())
        whenever(pins.findByBoardIdAndEvidenceId(boardId, evidenceId)).thenReturn(null)
        whenever(pins.findFirstByBoardIdOrderBySortOrderDesc(boardId)).thenReturn(pinRow())
        whenever(evidence.findById(evidenceId)).thenReturn(Optional.of(slice()))
        whenever(pins.save(any<BoardEvidencePinEntity>())).thenAnswer {
            (it.arguments[0] as BoardEvidencePinEntity).apply { id = pinId }
        }
        mvc.post("/boards/$boardId/evidence") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
            contentType = MediaType.APPLICATION_JSON
            content = """{"articleId":"a1","evidenceId":"$evidenceId"}"""
        }
            .andExpect {
                status { isOk() }
                jsonPath("$.sortOrder") { value(1) }
            }
    }
}
