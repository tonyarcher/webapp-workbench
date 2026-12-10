package timesupapi.atprotocol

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

private val ACTOR = AtprotocolActor(
    did = "did:plc:alice123",
    handle = "alice.bsky.social",
    displayName = "Alice A (@alice.bsky.social)",
    profileUrl = "https://bsky.app/profile/alice.bsky.social",
    avatarUrl = "https://cdn.bsky.app/avatar.jpg",
)

@WebMvcTest(AtprotocolController::class)
@Import(SecurityConfig::class, RequestIdFilter::class, IdentityUser::class, TransactionConfig::class)
class AtprotocolControllerTest {
    @Autowired
    lateinit var mvc: MockMvc

    @MockitoBean
    lateinit var decoder: JwtDecoder

    @MockitoBean
    lateinit var users: UserRepo

    @MockitoBean
    lateinit var resolver: AtprotocolResolver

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
    fun resolveReturnsActorWithoutWriting() {
        stubAuth()
        whenever(resolver.resolve("@alice.bsky.social")).thenReturn(ACTOR)
        postTo("/sources/atprotocol/resolve", """{"handle":"@alice.bsky.social"}""").andExpect {
            status { isOk() }
            jsonPath("$.did") { value("did:plc:alice123") }
            jsonPath("$.handle") { value("alice.bsky.social") }
        }
        verify(feeds, never()).saveAndFlush(any<FeedEntity>())
        verify(subs, never()).save(any())
    }

    @Test
    fun followCreatesFeedSubscribesAndIngests() {
        stubAuth()
        whenever(resolver.resolve("@alice.bsky.social")).thenReturn(ACTOR)
        whenever(feeds.findByXmlUrl("at://did:plc:alice123")).thenReturn(null)
        whenever(feeds.saveAndFlush(any<FeedEntity>())).thenAnswer {
            val entity: FeedEntity = it.getArgument(0)
            entity.id = UUID.randomUUID()
            entity
        }
        postTo("/sources/atprotocol", """{"handle":"@alice.bsky.social"}""").andExpect {
            status { isOk() }
            jsonPath("$.sourceKind") { value("atprotocol") }
            jsonPath("$.pageUrl") { value("https://bsky.app/profile/alice.bsky.social") }
        }
        verify(ingest).fetchAndIngest(any())
    }

    @Test
    fun followRaceConvergesOnExistingFeed() {
        stubAuth()
        whenever(resolver.resolve("@alice.bsky.social")).thenReturn(ACTOR)
        val existing = FeedEntity(id = UUID.randomUUID(), xmlUrl = "at://did:plc:alice123", sourceKind = "atprotocol")
        whenever(feeds.findByXmlUrl("at://did:plc:alice123")).thenReturn(null, existing)
        whenever(feeds.saveAndFlush(any<FeedEntity>())).thenThrow(
            org.springframework.dao.DataIntegrityViolationException("duplicate key"),
        )
        whenever(subs.existsByUserIdAndFeedId(any(), any())).thenReturn(true)
        postTo("/sources/atprotocol", """{"handle":"@alice.bsky.social"}""").andExpect {
            status { isOk() }
            jsonPath("$.id") { value(existing.id.toString()) }
        }
        verify(ingest).fetchAndIngest(existing.id!!)
    }

    @Test
    fun followReusesExistingFeed() {
        stubAuth()
        whenever(resolver.resolve("@alice.bsky.social")).thenReturn(ACTOR)
        val existing = FeedEntity(id = UUID.randomUUID(), xmlUrl = "at://did:plc:alice123", sourceKind = "atprotocol")
        whenever(feeds.findByXmlUrl("at://did:plc:alice123")).thenReturn(existing)
        whenever(subs.existsByUserIdAndFeedId(any(), any())).thenReturn(true)
        postTo("/sources/atprotocol", """{"handle":"@alice.bsky.social"}""").andExpect {
            status { isOk() }
            jsonPath("$.id") { value(existing.id.toString()) }
        }
        verify(feeds, never()).saveAndFlush(any<FeedEntity>())
    }

    @Test
    fun missingAuthIsRejected() {
        mvc.post("/sources/atprotocol/resolve") {
            header("X-Api-Version", "1")
            contentType = MediaType.APPLICATION_JSON
            content = """{"handle":"@alice.bsky.social"}"""
        }.andExpect { status { isUnauthorized() } }
        verify(resolver, never()).resolve(any())
    }
}
