package timesupapi.youtube

import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.mockito.kotlin.any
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
import timesupapi.ingest.IngestSync
import timesupapi.platform.IdentityUser
import timesupapi.platform.RequestIdFilter
import timesupapi.platform.SecurityConfig
import timesupapi.platform.TransactionConfig
import java.util.UUID

private const val CHANNEL_ID = "UC12345678901234567890ab"
private val CHANNEL = YoutubeSource(
    kind = "channel",
    channelId = CHANNEL_ID,
    playlistId = null,
    handle = "alicefilms",
    title = "Alice Films",
    pageUrl = "https://www.youtube.com/channel/$CHANNEL_ID",
    avatarUrl = "https://yt3.example.com/avatar.jpg",
)
private const val FEED_URL = "https://www.youtube.com/feeds/videos.xml?channel_id=$CHANNEL_ID"

@WebMvcTest(YoutubeController::class)
@Import(SecurityConfig::class, RequestIdFilter::class, IdentityUser::class, TransactionConfig::class)
class YoutubeControllerTest {
    @Autowired
    lateinit var mvc: MockMvc

    @MockitoBean
    lateinit var decoder: JwtDecoder

    @MockitoBean
    lateinit var users: UserRepo

    @MockitoBean
    lateinit var resolver: YoutubeResolver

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
    fun resolveReturnsChannelWithoutWriting() {
        stubAuth()
        whenever(resolver.resolve("@alicefilms")).thenReturn(CHANNEL)
        postTo("/sources/youtube/resolve", """{"input":"@alicefilms"}""").andExpect {
            status { isOk() }
            jsonPath("$.kind") { value("channel") }
            jsonPath("$.channelId") { value(CHANNEL_ID) }
            jsonPath("$.title") { value("Alice Films") }
        }
        verify(feeds, never()).saveAndFlush(any<FeedEntity>())
        verify(subs, never()).save(any())
    }

    @Test
    fun followCreatesFeedSubscribesAndIngests() {
        stubAuth()
        whenever(resolver.resolve("@alicefilms")).thenReturn(CHANNEL)
        whenever(feeds.findByXmlUrl(FEED_URL)).thenReturn(null)
        whenever(feeds.saveAndFlush(any<FeedEntity>())).thenAnswer {
            val entity: FeedEntity = it.getArgument(0)
            entity.id = UUID.randomUUID()
            entity
        }
        postTo("/sources/youtube", """{"input":"@alicefilms"}""").andExpect {
            status { isOk() }
            jsonPath("$.sourceKind") { value("youtube") }
            jsonPath("$.url") { value(FEED_URL) }
        }
        verify(ingest).fetchAndIngest(any())
    }

    @Test
    fun followRaceConvergesOnExistingFeed() {
        stubAuth()
        whenever(resolver.resolve("@alicefilms")).thenReturn(CHANNEL)
        val existing = FeedEntity(id = UUID.randomUUID(), xmlUrl = FEED_URL, sourceKind = "youtube")
        whenever(feeds.findByXmlUrl(FEED_URL)).thenReturn(null, existing)
        whenever(feeds.saveAndFlush(any<FeedEntity>())).thenThrow(
            org.springframework.dao.DataIntegrityViolationException("duplicate key"),
        )
        whenever(subs.existsByUserIdAndFeedId(any(), any())).thenReturn(true)
        postTo("/sources/youtube", """{"input":"@alicefilms"}""").andExpect {
            status { isOk() }
            jsonPath("$.id") { value(existing.id.toString()) }
        }
        verify(ingest).fetchAndIngest(existing.id!!)
    }

    @Test
    fun missingAuthIsRejected() {
        mvc.post("/sources/youtube/resolve") {
            header("X-Api-Version", "1")
            contentType = MediaType.APPLICATION_JSON
            content = """{"input":"@alicefilms"}"""
        }.andExpect { status { isUnauthorized() } }
        verify(resolver, never()).resolve(any())
    }
}
