package timesupapi.activitypub

import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.mockito.kotlin.any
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
import timesupapi.ingest.IngestSync
import timesupapi.platform.IdentityUser
import timesupapi.platform.RequestIdFilter
import timesupapi.platform.SecurityConfig
import timesupapi.platform.TransactionConfig
import java.util.UUID
import kotlin.test.assertEquals

private val ACTOR = ActorDoc(
    actorId = "https://example.social/users/alice",
    handle = "@alice@example.social",
    displayName = "Alice A (@alice@example.social)",
    profileUrl = "https://example.social/@alice",
    outboxUrl = "https://example.social/users/alice/outbox",
    iconUrl = "https://example.social/avatar.png",
)

@WebMvcTest(ActivityPubController::class, timesupapi.scrape.ClientItemsController::class)
@Import(SecurityConfig::class, RequestIdFilter::class, IdentityUser::class, TransactionConfig::class)
class ActivityPubControllerTest {
    @Autowired
    lateinit var mvc: MockMvc

    @MockitoBean
    lateinit var decoder: JwtDecoder

    @MockitoBean
    lateinit var users: UserRepo

    @MockitoBean
    lateinit var resolver: ActivityPubResolver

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
        whenever(resolver.resolve("@alice@example.social")).thenReturn(ACTOR)
        postTo("/sources/activitypub/resolve", """{"handle":"@alice@example.social"}""").andExpect {
            status { isOk() }
            jsonPath("$.actorId") { value("https://example.social/users/alice") }
            jsonPath("$.handle") { value("@alice@example.social") }
            jsonPath("$.outbox") { value("https://example.social/users/alice/outbox") }
        }
        verify(feeds, never()).save(any<FeedEntity>())
        verify(subs, never()).save(any())
    }

    @Test
    fun followCreatesFeedSubscribesAndIngests() {
        stubAuth()
        whenever(resolver.resolve("@alice@example.social")).thenReturn(ACTOR)
        whenever(feeds.findByXmlUrl(ACTOR.actorId)).thenReturn(null)
        whenever(feeds.saveAndFlush(any<FeedEntity>())).thenAnswer {
            val entity: FeedEntity = it.getArgument(0)
            entity.id = UUID.randomUUID()
            entity
        }
        postTo("/sources/activitypub", """{"handle":"@alice@example.social"}""").andExpect {
            status { isOk() }
            jsonPath("$.sourceKind") { value("activitypub") }
            jsonPath("$.pageUrl") { value("https://example.social/@alice") }
        }
        verify(ingest).fetchAndIngest(any())
    }

    @Test
    fun followRaceConvergesOnExistingFeed() {
        stubAuth()
        whenever(resolver.resolve("@alice@example.social")).thenReturn(ACTOR)
        val existing = FeedEntity(id = UUID.randomUUID(), xmlUrl = ACTOR.actorId, sourceKind = "activitypub")
        whenever(feeds.findByXmlUrl(ACTOR.actorId)).thenReturn(null, existing)
        whenever(feeds.saveAndFlush(any<FeedEntity>())).thenThrow(
            org.springframework.dao.DataIntegrityViolationException("duplicate key"),
        )
        whenever(subs.existsByUserIdAndFeedId(any(), any())).thenReturn(true)
        postTo("/sources/activitypub", """{"handle":"@alice@example.social"}""").andExpect {
            status { isOk() }
            jsonPath("$.id") { value(existing.id.toString()) }
        }
        verify(ingest).fetchAndIngest(existing.id!!)
    }

    @Test
    fun followReusesExistingFeed() {
        stubAuth()
        whenever(resolver.resolve("@alice@example.social")).thenReturn(ACTOR)
        val existing = FeedEntity(id = UUID.randomUUID(), xmlUrl = ACTOR.actorId, sourceKind = "activitypub")
        whenever(feeds.findByXmlUrl(ACTOR.actorId)).thenReturn(existing)
        whenever(subs.existsByUserIdAndFeedId(any(), any())).thenReturn(true)
        postTo("/sources/activitypub", """{"handle":"@alice@example.social"}""").andExpect {
            status { isOk() }
            jsonPath("$.id") { value(existing.id.toString()) }
        }
        verify(feeds, never()).save(any<FeedEntity>())
    }

    @Test
    fun missingAuthIsRejected() {
        mvc.post("/sources/activitypub/resolve") {
            header("X-Api-Version", "1")
            contentType = MediaType.APPLICATION_JSON
            content = """{"handle":"@alice@example.social"}"""
        }.andExpect { status { isUnauthorized() } }
        verify(resolver, never()).resolve(any())
    }

    @Test
    fun clientItemsUnknownFeedIsNotFound() {
        stubAuth()
        whenever(feeds.findById(any())).thenReturn(java.util.Optional.empty())
        postTo("/feeds/${UUID.randomUUID()}/client-items", """{"items":[]}""").andExpect { status { isNotFound() } }
    }

    @Test
    fun clientItemsMalformedIdIsNotFound() {
        stubAuth()
        postTo("/feeds/not-a-uuid/client-items", """{"items":[]}""").andExpect { status { isNotFound() } }
    }

    @Test
    fun clientItemsUnsubscribedFeedIsNotFound() {
        stubAuth()
        val feed = FeedEntity(id = UUID.randomUUID(), xmlUrl = "https://example.com/page", sourceKind = "browser")
        whenever(feeds.findById(feed.id!!)).thenReturn(java.util.Optional.of(feed))
        whenever(subs.existsByUserIdAndFeedId(any(), any())).thenReturn(false)
        postTo("/feeds/${feed.id}/client-items", """{"items":[]}""").andExpect { status { isNotFound() } }
    }

    @Test
    fun clientItemsNonBrowserFeedIsBadRequest() {
        stubAuth()
        val feed = FeedEntity(id = UUID.randomUUID(), xmlUrl = "https://example.com/rss", sourceKind = "rss")
        whenever(feeds.findById(feed.id!!)).thenReturn(java.util.Optional.of(feed))
        whenever(subs.existsByUserIdAndFeedId(any(), any())).thenReturn(true)
        postTo("/feeds/${feed.id}/client-items", """{"items":[]}""").andExpect { status { isBadRequest() } }
    }

    @Test
    fun clientItemsFiltersInvalidAndSavesValid() {
        stubAuth()
        val feed = FeedEntity(id = UUID.randomUUID(), xmlUrl = "https://example.com/page", sourceKind = "browser")
        whenever(feeds.findById(feed.id!!)).thenReturn(java.util.Optional.of(feed))
        whenever(subs.existsByUserIdAndFeedId(any(), any())).thenReturn(true)
        whenever(ingest.ingestClientItems(any(), any())).thenReturn(1)
        val body = """{"items":[{"title":"Good","link":"https://example.com/a"},""" +
            """{"title":"","link":"https://example.com/b"},{"title":"Bad","link":"ftp://example.com/c"}]}"""
        postTo("/feeds/${feed.id}/client-items", body).andExpect {
            status { isOk() }
            jsonPath("$.saved") { value(1) }
        }
        val captor = org.mockito.kotlin.argumentCaptor<List<timesupapi.feeds.ParsedItem>>()
        verify(ingest).ingestClientItems(any(), captor.capture())
        assertEquals(1, captor.firstValue.size)
        assertEquals("https://example.com/a", captor.firstValue[0].guid)
    }

    @Test
    fun clientItemsEmptyListSavesZero() {
        stubAuth()
        val feed = FeedEntity(id = UUID.randomUUID(), xmlUrl = "https://example.com/page", sourceKind = "browser")
        whenever(feeds.findById(feed.id!!)).thenReturn(java.util.Optional.of(feed))
        whenever(subs.existsByUserIdAndFeedId(any(), any())).thenReturn(true)
        postTo("/feeds/${feed.id}/client-items", """{"items":[]}""").andExpect {
            status { isOk() }
            jsonPath("$.saved") { value(0) }
        }
    }

    @Test
    fun clientItemsPreserveGuidPublishedSummaryContent() {
        stubAuth()
        val feed = FeedEntity(id = UUID.randomUUID(), xmlUrl = "https://example.com/page", sourceKind = "browser")
        whenever(feeds.findById(feed.id!!)).thenReturn(java.util.Optional.of(feed))
        whenever(subs.existsByUserIdAndFeedId(any(), any())).thenReturn(true)
        whenever(ingest.ingestClientItems(any(), any())).thenReturn(1)
        val body = """{"items":[{"guid":"g1","title":"Keep","link":"https://example.com/a",""" +
            """"summary":"sum","content":"<p>c</p>","published":12345}]}"""
        postTo("/feeds/${feed.id}/client-items", body).andExpect { status { isOk() } }
        val captor = org.mockito.kotlin.argumentCaptor<List<timesupapi.feeds.ParsedItem>>()
        verify(ingest).ingestClientItems(any(), captor.capture())
        val item = captor.firstValue[0]
        assertEquals("g1", item.guid)
        assertEquals(12345L, item.published)
        assertEquals("sum", item.summary)
        assertEquals("<p>c</p>", item.content)
    }

    @Test
    fun clientItemsMissingItemsFieldSavesZero() {
        stubAuth()
        val feed = FeedEntity(id = UUID.randomUUID(), xmlUrl = "https://example.com/page", sourceKind = "browser")
        whenever(feeds.findById(feed.id!!)).thenReturn(java.util.Optional.of(feed))
        whenever(subs.existsByUserIdAndFeedId(any(), any())).thenReturn(true)
        postTo("/feeds/${feed.id}/client-items", "{}").andExpect {
            status { isOk() }
            jsonPath("$.saved") { value(0) }
        }
    }
}
