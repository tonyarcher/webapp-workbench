package timesupapi.websub

import org.junit.jupiter.api.Test
import org.mockito.kotlin.any
import org.mockito.kotlin.whenever
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest
import org.springframework.context.annotation.Import
import org.springframework.http.MediaType
import org.springframework.security.oauth2.jwt.JwtDecoder
import org.springframework.test.context.bean.override.mockito.MockitoBean
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.get
import org.springframework.test.web.servlet.post
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.content
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.status
import timesupapi.feeds.FeedEntity
import timesupapi.feeds.FeedRepo
import timesupapi.ingest.IngestService
import timesupapi.platform.RequestIdFilter
import timesupapi.platform.SecurityConfig
import java.util.Optional
import java.util.UUID
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

private const val ROW_SECRET = "row-secret-value"
private const val CHALLENGE = "challenge-code"
private const val TOPIC = "https://example.com/rss.xml"
private const val HUB = "https://hub.example.com/push"

private fun hmacHeader(secret: String, body: ByteArray): String {
    val mac = Mac.getInstance("HmacSHA256")
    mac.init(SecretKeySpec(secret.toByteArray(Charsets.UTF_8), "HmacSHA256"))
    val hex = mac.doFinal(body).joinToString("") { "%02x".format(it) }
    return "sha256=$hex"
}

@WebMvcTest(WebsubCallbackController::class)
@Import(SecurityConfig::class, RequestIdFilter::class, WebsubService::class)
class WebsubCallbackControllerTest {
    @Autowired
    lateinit var mvc: MockMvc

    @MockitoBean
    lateinit var decoder: JwtDecoder

    @MockitoBean
    lateinit var feeds: FeedRepo

    @MockitoBean
    lateinit var rows: WebsubRepo

    @MockitoBean
    lateinit var ingest: IngestService

    private val feedId = UUID.randomUUID()
    private val feed = FeedEntity(id = feedId, xmlUrl = TOPIC, title = "T")

    private fun row(): WebsubEntity = WebsubEntity(
        feedId = feedId,
        hubUrl = HUB,
        topicUrl = TOPIC,
        secret = ROW_SECRET,
        status = "pending",
    )

    private fun stubRow() {
        whenever(feeds.findById(feedId)).thenReturn(Optional.of(feed))
        whenever(rows.findById(feedId)).thenReturn(Optional.of(row()))
        whenever(rows.save(any<WebsubEntity>())).thenAnswer { it.getArgument(0) }
    }

    @Test
    fun subscribeEchoesChallenge() {
        stubRow()
        mvc.get("/websub/callback/$feedId") {
            param("token", ROW_SECRET)
            param("hub.mode", "subscribe")
            param("hub.topic", TOPIC)
            param("hub.challenge", CHALLENGE)
        }.andExpect {
            status { isOk() }
            content { string(CHALLENGE) }
            content { contentTypeCompatibleWith(MediaType.TEXT_PLAIN) }
        }
    }

    @Test
    fun wrongTokenIsNotFound() {
        stubRow()
        mvc.get("/websub/callback/$feedId") {
            param("token", "wrong")
            param("hub.mode", "subscribe")
            param("hub.topic", TOPIC)
            param("hub.challenge", CHALLENGE)
        }.andExpect {
            status { isNotFound() }
            jsonPath("$.error") { exists() }
        }
    }

    @Test
    fun wrongTopicIsNotFound() {
        stubRow()
        mvc.get("/websub/callback/$feedId") {
            param("token", ROW_SECRET)
            param("hub.mode", "subscribe")
            param("hub.topic", "https://example.com/other.xml")
            param("hub.challenge", CHALLENGE)
        }.andExpect {
            status { isNotFound() }
            jsonPath("$.error") { exists() }
        }
    }

    @Test
    fun unsubscribeRemovesRow() {
        stubRow()
        mvc.get("/websub/callback/$feedId") {
            param("token", ROW_SECRET)
            param("hub.mode", "unsubscribe")
            param("hub.topic", TOPIC)
            param("hub.challenge", CHALLENGE)
        }.andExpect {
            status { isOk() }
            content { string(CHALLENGE) }
        }
        org.mockito.kotlin.verify(rows).delete(any<WebsubEntity>())
    }

    @Test
    fun missingTokenIsNotFound() {
        stubRow()
        mvc.get("/websub/callback/$feedId") {
            param("hub.mode", "subscribe")
            param("hub.topic", TOPIC)
            param("hub.challenge", CHALLENGE)
        }.andExpect {
            status { isNotFound() }
        }
    }

    @Test
    fun missingFeedIsNotFound() {
        whenever(feeds.findById(feedId)).thenReturn(Optional.empty())
        mvc.get("/websub/callback/$feedId") {
            param("token", ROW_SECRET)
            param("hub.mode", "subscribe")
            param("hub.topic", TOPIC)
            param("hub.challenge", CHALLENGE)
        }.andExpect {
            status { isNotFound() }
        }
    }

    @Test
    fun missingRowIsNotFound() {
        whenever(feeds.findById(feedId)).thenReturn(Optional.of(feed))
        whenever(rows.findById(feedId)).thenReturn(Optional.empty())
        mvc.get("/websub/callback/$feedId") {
            param("token", ROW_SECRET)
            param("hub.mode", "subscribe")
            param("hub.topic", TOPIC)
            param("hub.challenge", CHALLENGE)
        }.andExpect {
            status { isNotFound() }
        }
    }

    @Test
    fun missingChallengeIsBadRequest() {
        stubRow()
        mvc.get("/websub/callback/$feedId") {
            param("token", ROW_SECRET)
            param("hub.mode", "subscribe")
            param("hub.topic", TOPIC)
        }.andExpect {
            status { isBadRequest() }
        }
    }

    @Test
    fun blankChallengeIsBadRequest() {
        stubRow()
        mvc.get("/websub/callback/$feedId") {
            param("token", ROW_SECRET)
            param("hub.mode", "subscribe")
            param("hub.topic", TOPIC)
            param("hub.challenge", "  ")
        }.andExpect {
            status { isBadRequest() }
        }
    }

    @Test
    fun leaseSecondsAreHonored() {
        stubRow()
        mvc.get("/websub/callback/$feedId") {
            param("token", ROW_SECRET)
            param("hub.mode", "subscribe")
            param("hub.topic", TOPIC)
            param("hub.challenge", CHALLENGE)
            param("hub.lease_seconds", "3600")
        }.andExpect {
            status { isOk() }
        }
        val saved = org.mockito.kotlin.argumentCaptor<WebsubEntity>()
        org.mockito.kotlin.verify(rows).save(saved.capture())
        val skew = saved.firstValue.leaseExpiresAt!!.epochSecond - java.time.Instant.now().epochSecond
        assert(skew in 3_590L..3_610L)
    }

    @Test
    fun brokenLeaseFallsBackToDefault() {
        stubRow()
        mvc.get("/websub/callback/$feedId") {
            param("token", ROW_SECRET)
            param("hub.mode", "subscribe")
            param("hub.topic", TOPIC)
            param("hub.challenge", CHALLENGE)
            param("hub.lease_seconds", "not-a-number")
        }.andExpect {
            status { isOk() }
        }
    }

    @Test
    fun unknownModeIsBadRequest() {
        stubRow()
        mvc.get("/websub/callback/$feedId") {
            param("token", ROW_SECRET)
            param("hub.mode", "deny")
            param("hub.topic", TOPIC)
            param("hub.challenge", CHALLENGE)
        }.andExpect {
            status { isBadRequest() }
            jsonPath("$.error") { exists() }
        }
    }

    @Test
    fun validHmacIngests() {
        stubRow()
        val body = "<rss version=\"2.0\"><channel><title>T</title></channel></rss>".toByteArray()
        mvc.post("/websub/callback/$feedId") {
            param("token", ROW_SECRET)
            header("X-Hub-Signature", hmacHeader(ROW_SECRET, body))
            contentType = MediaType.APPLICATION_ATOM_XML
            content = body
        }.andExpect {
            status { isNoContent() }
        }
        org.mockito.kotlin.verify(ingest).ingestXml(feed, String(body, Charsets.UTF_8))
    }

    @Test
    fun badHmacIsForbidden() {
        stubRow()
        val body = "<rss/>".toByteArray()
        mvc.post("/websub/callback/$feedId") {
            param("token", ROW_SECRET)
            header("X-Hub-Signature", "sha256=deadbeef")
            contentType = MediaType.APPLICATION_ATOM_XML
            content = body
        }.andExpect {
            status { isForbidden() }
            jsonPath("$.error") { exists() }
        }
    }

    @Test
    fun missingHmacIsForbidden() {
        stubRow()
        mvc.post("/websub/callback/$feedId") {
            param("token", ROW_SECRET)
            contentType = MediaType.APPLICATION_ATOM_XML
            content = "<rss/>".toByteArray()
        }.andExpect {
            status { isForbidden() }
        }
    }

    @Test
    fun pushWrongTokenIsNotFound() {
        stubRow()
        val body = "<rss/>".toByteArray()
        mvc.post("/websub/callback/$feedId") {
            param("token", "wrong")
            header("X-Hub-Signature", hmacHeader(ROW_SECRET, body))
            contentType = MediaType.APPLICATION_ATOM_XML
            content = body
        }.andExpect {
            status { isNotFound() }
        }
    }

    @Test
    fun pushMissingFeedIsNotFound() {
        whenever(feeds.findById(feedId)).thenReturn(Optional.empty())
        mvc.post("/websub/callback/$feedId") {
            param("token", ROW_SECRET)
            contentType = MediaType.APPLICATION_ATOM_XML
            content = "<rss/>".toByteArray()
        }.andExpect {
            status { isNotFound() }
        }
    }

    @Test
    fun pushMissingRowIsNotFound() {
        whenever(feeds.findById(feedId)).thenReturn(Optional.of(feed))
        whenever(rows.findById(feedId)).thenReturn(Optional.empty())
        mvc.post("/websub/callback/$feedId") {
            param("token", ROW_SECRET)
            contentType = MediaType.APPLICATION_ATOM_XML
            content = "<rss/>".toByteArray()
        }.andExpect {
            status { isNotFound() }
        }
    }

    @Test
    fun unprefixedSignatureIsForbidden() {
        stubRow()
        mvc.post("/websub/callback/$feedId") {
            param("token", ROW_SECRET)
            header("X-Hub-Signature", "bogus")
            contentType = MediaType.APPLICATION_ATOM_XML
            content = "<rss/>".toByteArray()
        }.andExpect {
            status { isForbidden() }
        }
    }

    @Test
    fun oversizedBodyIsRejected() {
        stubRow()
        val body = ByteArray(262_145) { 'a'.code.toByte() }
        val result = mvc.post("/websub/callback/$feedId") {
            param("token", ROW_SECRET)
            header("X-Hub-Signature", hmacHeader(ROW_SECRET, body))
            contentType = MediaType.APPLICATION_ATOM_XML
            content = body
        }.andReturn()
        kotlin.test.assertEquals(413, result.response.status)
    }

    @Test
    fun malformedXmlIsBadRequest() {
        stubRow()
        val body = "not xml at all <>".toByteArray()
        whenever(ingest.ingestXml(any(), any())).thenThrow(IllegalArgumentException("bad xml"))
        mvc.post("/websub/callback/$feedId") {
            param("token", ROW_SECRET)
            header("X-Hub-Signature", hmacHeader(ROW_SECRET, body))
            contentType = MediaType.APPLICATION_ATOM_XML
            content = body
        }.andExpect {
            status { isBadRequest() }
            jsonPath("$.error") { exists() }
        }
    }
}
