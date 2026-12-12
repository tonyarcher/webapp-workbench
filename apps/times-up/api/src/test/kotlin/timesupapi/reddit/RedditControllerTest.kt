package timesupapi.reddit

import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.mockito.kotlin.any
import org.mockito.kotlin.never
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest
import org.springframework.context.annotation.Import
import org.springframework.http.HttpStatus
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
import timesupapi.ingest.IngestSync
import timesupapi.platform.ApiException
import timesupapi.platform.IdentityUser
import timesupapi.platform.RequestIdFilter
import timesupapi.platform.SecurityConfig
import timesupapi.platform.TransactionConfig
import java.util.UUID

private val SUB = RedditSource(
    kind = "subreddit",
    name = "programming",
    title = "Programming",
    url = "https://www.reddit.com/r/programming/",
    iconUrl = "https://styles.redditmedia.com/icon.png",
)
private const val LISTING_URL = "https://www.reddit.com/r/programming/hot.json?raw_json=1"

@WebMvcTest(RedditController::class)
@Import(SecurityConfig::class, RequestIdFilter::class, IdentityUser::class, TransactionConfig::class)
class RedditControllerTest {
    @Autowired
    lateinit var mvc: MockMvc

    @MockitoBean
    lateinit var decoder: JwtDecoder

    @MockitoBean
    lateinit var users: UserRepo

    @MockitoBean
    lateinit var resolver: RedditResolver

    @MockitoBean
    lateinit var feeds: FeedRepo

    @MockitoBean
    lateinit var subs: SubscriptionRepo

    @MockitoBean
    lateinit var sync: IngestSync

    @MockitoBean
    lateinit var ingest: IngestService

    @MockitoBean
    lateinit var transactionManager: PlatformTransactionManager

    @MockitoBean
    lateinit var policies: timesupapi.policy.SourcePolicyService

    @MockitoBean
    lateinit var audit: timesupapi.policy.AuditService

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
            UserEntity(id = UUID.randomUUID(), label = "identity", subject = "u1", username = "alice"),
        )
    }

    private fun postTo(path: String, body: String) = mvc.post(path) {
        header("X-Api-Version", "1")
        header("Authorization", "Bearer good")
        contentType = MediaType.APPLICATION_JSON
        content = body
    }

    @Test
    fun resolveReturnsSourceWithoutWriting() {
        stubAuth()
        whenever(resolver.resolve("r/programming")).thenReturn(SUB)
        postTo("/sources/reddit/resolve", """{"input":"r/programming"}""").andExpect {
            status { isOk() }
            jsonPath("$.kind") { value("subreddit") }
            jsonPath("$.name") { value("programming") }
            jsonPath("$.title") { value("Programming") }
        }
        verify(feeds, never()).saveAndFlush(any<FeedEntity>())
    }

    @Test
    fun resolveWithoutCredentialsIsServiceUnavailable() {
        stubAuth()
        whenever(resolver.resolve(any())).thenThrow(ApiException(HttpStatus.SERVICE_UNAVAILABLE, REDDIT_NOT_CONFIGURED))
        postTo("/sources/reddit/resolve", """{"input":"r/programming"}""").andExpect {
            status { isServiceUnavailable() }
        }
    }

    @Test
    fun followCreatesFeedSubscribesAndIngests() {
        stubAuth()
        whenever(resolver.resolve("r/programming")).thenReturn(SUB)
        whenever(feeds.findByXmlUrl(LISTING_URL)).thenReturn(null)
        whenever(feeds.saveAndFlush(any<FeedEntity>())).thenAnswer {
            val entity: FeedEntity = it.getArgument(0)
            entity.id = UUID.randomUUID()
            entity
        }
        postTo("/sources/reddit", """{"input":"r/programming"}""").andExpect {
            status { isOk() }
            jsonPath("$.sourceKind") { value("reddit") }
            jsonPath("$.url") { value(LISTING_URL) }
        }
        verify(ingest).fetchAndIngest(any())
    }

    @Test
    fun followWithoutCredentialsStillCreatesFeed() {
        stubAuth()
        whenever(resolver.resolve(any())).thenThrow(ApiException(HttpStatus.SERVICE_UNAVAILABLE, REDDIT_NOT_CONFIGURED))
        whenever(feeds.findByXmlUrl(LISTING_URL)).thenReturn(null)
        whenever(feeds.saveAndFlush(any<FeedEntity>())).thenAnswer {
            val entity: FeedEntity = it.getArgument(0)
            entity.id = UUID.randomUUID()
            entity
        }
        postTo("/sources/reddit", """{"input":"r/programming"}""").andExpect {
            status { isOk() }
            jsonPath("$.title") { value("r/programming") }
        }
        verify(ingest).fetchAndIngest(any())
    }

    @Test
    fun followRaceConvergesOnExistingFeed() {
        stubAuth()
        whenever(resolver.resolve("r/programming")).thenReturn(SUB)
        val existing = FeedEntity(id = UUID.randomUUID(), xmlUrl = LISTING_URL, sourceKind = "reddit")
        whenever(feeds.findByXmlUrl(LISTING_URL)).thenReturn(null, existing)
        whenever(feeds.saveAndFlush(any<FeedEntity>())).thenThrow(
            org.springframework.dao.DataIntegrityViolationException("duplicate key"),
        )
        whenever(subs.existsByUserIdAndFeedId(any(), any())).thenReturn(true)
        postTo("/sources/reddit", """{"input":"r/programming"}""").andExpect {
            status { isOk() }
            jsonPath("$.id") { value(existing.id.toString()) }
        }
        verify(ingest).fetchAndIngest(existing.id!!)
    }

    @Test
    fun missingAuthIsRejected() {
        mvc.post("/sources/reddit/resolve") {
            header("X-Api-Version", "1")
            contentType = MediaType.APPLICATION_JSON
            content = """{"input":"r/programming"}"""
        }.andExpect { status { isUnauthorized() } }
        verify(resolver, never()).resolve(any())
    }
}
