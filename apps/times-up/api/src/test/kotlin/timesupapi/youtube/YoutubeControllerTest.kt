package timesupapi.youtube

import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.mockito.kotlin.any
import org.mockito.kotlin.never
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import org.springframework.http.MediaType
import org.springframework.security.oauth2.jwt.Jwt
import org.springframework.test.web.servlet.post
import org.springframework.transaction.support.SimpleTransactionStatus
import timesupapi.feeds.FeedEntity
import timesupapi.feeds.UserEntity
import timesupapi.platform.WebSliceTestBase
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

class YoutubeControllerTest : WebSliceTestBase() {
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
        whenever(youtubeResolver.resolve("@alicefilms")).thenReturn(CHANNEL)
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
        whenever(youtubeResolver.resolve("@alicefilms")).thenReturn(CHANNEL)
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
        whenever(youtubeResolver.resolve("@alicefilms")).thenReturn(CHANNEL)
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
        verify(youtubeResolver, never()).resolve(any())
    }
}
