package timesupapi.reddit

import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.mockito.kotlin.any
import org.mockito.kotlin.never
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import org.springframework.http.HttpStatus
import org.springframework.http.MediaType
import org.springframework.security.oauth2.jwt.Jwt
import org.springframework.test.web.servlet.post
import org.springframework.transaction.support.SimpleTransactionStatus
import timesupapi.feeds.FeedEntity
import timesupapi.feeds.UserEntity
import timesupapi.platform.ApiException
import timesupapi.platform.WebSliceTestBase
import java.util.UUID

private val SUB = RedditSource(
    kind = "subreddit",
    name = "programming",
    title = "Programming",
    url = "https://www.reddit.com/r/programming/",
    iconUrl = "https://styles.redditmedia.com/icon.png",
)
private const val LISTING_URL = "https://www.reddit.com/r/programming/hot.json?raw_json=1"

class RedditControllerTest : WebSliceTestBase() {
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
        whenever(redditResolver.resolve("r/programming")).thenReturn(SUB)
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
        whenever(
            redditResolver.resolve(any()),
        ).thenThrow(ApiException(HttpStatus.SERVICE_UNAVAILABLE, REDDIT_NOT_CONFIGURED))
        postTo("/sources/reddit/resolve", """{"input":"r/programming"}""").andExpect {
            status { isServiceUnavailable() }
        }
    }

    @Test
    fun followCreatesFeedSubscribesAndIngests() {
        stubAuth()
        whenever(redditResolver.resolve("r/programming")).thenReturn(SUB)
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
        whenever(
            redditResolver.resolve(any()),
        ).thenThrow(ApiException(HttpStatus.SERVICE_UNAVAILABLE, REDDIT_NOT_CONFIGURED))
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
        whenever(redditResolver.resolve("r/programming")).thenReturn(SUB)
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
        verify(redditResolver, never()).resolve(any())
    }
}
