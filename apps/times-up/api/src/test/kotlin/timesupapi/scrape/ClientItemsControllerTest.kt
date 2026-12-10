package timesupapi.scrape
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.mockito.kotlin.any
import org.mockito.kotlin.argThat
import org.mockito.kotlin.mock
import org.mockito.kotlin.never
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest
import org.springframework.context.annotation.Import
import org.springframework.http.MediaType
import org.springframework.security.oauth2.jwt.Jwt
import org.springframework.security.oauth2.jwt.JwtDecoder
import org.springframework.test.context.bean.override.mockito.MockitoBean
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.post
import org.springframework.transaction.PlatformTransactionManager
import org.springframework.transaction.support.SimpleTransactionStatus
import timesupapi.feeds.FeedEntity
import timesupapi.feeds.FeedRepo
import timesupapi.feeds.SubscriptionRepo
import timesupapi.feeds.UserEntity
import timesupapi.feeds.UserRepo
import timesupapi.ingest.IngestService
import timesupapi.platform.IdentityUser
import timesupapi.platform.RequestIdFilter
import timesupapi.platform.SecurityConfig
import timesupapi.platform.TransactionConfig
import java.util.UUID

/** Items rendered in the reader's own browser are submitted back for the shared save pipeline. */
@WebMvcTest(ClientItemsController::class)
@Import(SecurityConfig::class, RequestIdFilter::class, IdentityUser::class, TransactionConfig::class)
class ClientItemsControllerTest {
    @Autowired
    lateinit var mvc: MockMvc

    @MockitoBean
    lateinit var decoder: JwtDecoder

    @MockitoBean
    lateinit var users: UserRepo

    @MockitoBean
    lateinit var feeds: FeedRepo

    @MockitoBean
    lateinit var subs: SubscriptionRepo

    @MockitoBean
    lateinit var ingest: IngestService

    @MockitoBean
    lateinit var transactionManager: PlatformTransactionManager

    private val userId = UUID.randomUUID()

    @BeforeEach
    fun stubTransactions() {
        whenever(transactionManager.getTransaction(any())).thenReturn(SimpleTransactionStatus())
    }

    private fun stubAuth() {
        whenever(decoder.decode(any())).thenReturn(
            Jwt.withTokenValue("tok")
                .header("alg", "RS256")
                .claim("sub", "u1")
                .claim("aud", listOf("times-up"))
                .build(),
        )
        whenever(users.findBySubject("u1")).thenReturn(
            UserEntity(id = userId, label = "identity", subject = "u1", username = "alice"),
        )
    }

    private fun browserFeed(): FeedEntity = FeedEntity(
        id = UUID.randomUUID(),
        xmlUrl = "https://example.com/blog",
        title = "Blog",
        sourceKind = "browser",
        pageUrl = "https://example.com/blog",
        itemSelector = "article",
    )

    private fun submit(id: String, body: String) = mvc.post("/feeds/$id/client-items") {
        header("X-Api-Version", "1")
        header("Authorization", "Bearer good")
        contentType = MediaType.APPLICATION_JSON
        content = body
    }

    @Test
    fun missingAuthIsRejected() {
        mvc.post("/feeds/" + UUID.randomUUID().toString() + "/client-items") {
            header("X-Api-Version", "1")
            contentType = MediaType.APPLICATION_JSON
            content = """{"items":[]}"""
        }.andExpect { status { isUnauthorized() } }
    }

    @Test
    fun unknownFeedIsNotFound() {
        stubAuth()
        whenever(feeds.findById(any())).thenReturn(java.util.Optional.empty())
        submit(UUID.randomUUID().toString(), """{"items":[]}""").andExpect { status { isNotFound() } }
    }

    @Test
    fun unsubscribedFeedIsNotFound() {
        stubAuth()
        val feed = browserFeed()
        whenever(feeds.findById(feed.id!!)).thenReturn(java.util.Optional.of(feed))
        whenever(subs.existsByUserIdAndFeedId(userId, feed.id!!)).thenReturn(false)
        submit(feed.id.toString(), """{"items":[]}""").andExpect { status { isNotFound() } }
        verify(ingest, never()).ingestClientItems(any(), any())
    }

    @Test
    fun nonBrowserFeedIsRejected() {
        stubAuth()
        val feed = browserFeed().apply { sourceKind = "scrape" }
        whenever(feeds.findById(feed.id!!)).thenReturn(java.util.Optional.of(feed))
        whenever(subs.existsByUserIdAndFeedId(userId, feed.id!!)).thenReturn(true)
        submit(feed.id.toString(), """{"items":[]}""").andExpect { status { isBadRequest() } }
        verify(ingest, never()).ingestClientItems(any(), any())
    }

    @Test
    fun skipsItemsWithoutTitleOrLink() {
        stubAuth()
        val feed = browserFeed()
        whenever(feeds.findById(feed.id!!)).thenReturn(java.util.Optional.of(feed))
        whenever(subs.existsByUserIdAndFeedId(userId, feed.id!!)).thenReturn(true)
        whenever(ingest.ingestClientItems(any(), any())).thenReturn(1)
        submit(
            feed.id.toString(),
            """{"items":[
                {"title":"  ","link":"https://example.com/a"},
                {"title":"No link","link":"not a url"},
                {"title":"Good","link":"https://example.com/good"}
            ]}""",
        ).andExpect {
            status { isOk() }
            jsonPath("$.saved") { value(1) }
        }
        verify(ingest).ingestClientItems(
            any(),
            argThat { items -> items.size == 1 && items[0].link == "https://example.com/good" },
        )
    }

    @Test
    fun capsItemsAtFifty() {
        stubAuth()
        val feed = browserFeed()
        whenever(feeds.findById(feed.id!!)).thenReturn(java.util.Optional.of(feed))
        whenever(subs.existsByUserIdAndFeedId(userId, feed.id!!)).thenReturn(true)
        whenever(ingest.ingestClientItems(any(), any())).thenReturn(50)
        val items = (1..51).joinToString(",") { """{"title":"T$it","link":"https://example.com/$it"}""" }
        submit(feed.id.toString(), """{"items":[$items]}""").andExpect {
            status { isOk() }
            jsonPath("$.saved") { value(50) }
        }
        verify(ingest).ingestClientItems(any(), argThat { items -> items.size == 50 })
    }

    @Test
    fun invalidFeedIdIsNotFound() {
        stubAuth()
        submit("not-a-uuid", """{"items":[]}""").andExpect { status { isNotFound() } }
    }
}
