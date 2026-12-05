package timesupapi.push

import org.junit.jupiter.api.Test
import org.mockito.kotlin.any
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.TestConfiguration
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Import
import org.springframework.http.MediaType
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
import java.util.UUID

private fun pushJwt(sub: String): Jwt = Jwt.withTokenValue("tok")
    .header("alg", "RS256")
    .claim("sub", sub)
    .claim("preferred_username", "alice")
    .claim("aud", listOf("times-up"))
    .build()

@TestConfiguration
class PushVapidEnabledConfig {
    @Bean
    fun vapidSettings(): VapidSettings = VapidSettings("pub-key", "priv-key", "mailto:test@example.com")
}

@WebMvcTest(PushController::class)
@Import(SecurityConfig::class, RequestIdFilter::class, IdentityUser::class, PushVapidEnabledConfig::class)
class PushControllerTest {
    @Autowired lateinit var mvc: MockMvc

    @MockitoBean lateinit var decoder: JwtDecoder

    @MockitoBean lateinit var users: UserRepo

    @MockitoBean lateinit var subscriptionsService: PushSubscriptionService

    @MockitoBean lateinit var subscriptions: PushSubscriptionRepo

    @MockitoBean lateinit var sender: PushSender

    private val uid = UUID.randomUUID()

    private fun auth() {
        whenever(decoder.decode(any())).thenReturn(pushJwt("u1"))
        whenever(users.findBySubject("u1")).thenReturn(
            UserEntity(id = uid, label = "identity", subject = "u1", username = "alice"),
        )
    }

    private fun authHeaders() = listOf(
        "X-Api-Version" to "1",
        "Authorization" to "Bearer good",
    )

    @Test
    fun vapidPublicKeyIsServedWhenConfigured() {
        auth()
        mvc.get("/push/vapid-public-key") {
            authHeaders().forEach { header(it.first, it.second) }
        }.andExpect {
            status { isOk() }
            jsonPath("$.publicKey") { value("pub-key") }
        }
    }

    @Test
    fun subscribeDelegatesToService() {
        auth()
        mvc.post("/push/subscriptions") {
            authHeaders().forEach { header(it.first, it.second) }
            contentType = MediaType.APPLICATION_JSON
            content = """{"endpoint":"https://push.example.com/s","p256dh":"k","auth":"a"}"""
        }.andExpect { status { isOk() } }
        verify(subscriptionsService).register(any(), any())
    }

    @Test
    fun unsubscribeDelegatesToService() {
        auth()
        mvc.delete("/push/subscriptions") {
            authHeaders().forEach { header(it.first, it.second) }
            contentType = MediaType.APPLICATION_JSON
            content = """{"endpoint":"https://push.example.com/s"}"""
        }.andExpect { status { isOk() } }
        verify(subscriptionsService).remove(any(), any())
    }

    @Test
    fun testPushCountsSentSubscriptions() {
        auth()
        val sub = PushSubscriptionEntity(userId = uid, endpoint = "https://push.example.com/s")
        whenever(subscriptions.findByUserId(uid)).thenReturn(listOf(sub))
        whenever(sender.send(any(), any())).thenReturn(PushSendResult.SENT)

        mvc.post("/push/test") {
            authHeaders().forEach { header(it.first, it.second) }
        }.andExpect {
            status { isOk() }
            jsonPath("$.sent") { value(1) }
        }
    }

    @Test
    fun testPushDeletesGoneSubscriptions() {
        auth()
        val sub = PushSubscriptionEntity(userId = uid, endpoint = "https://push.example.com/s")
        whenever(subscriptions.findByUserId(uid)).thenReturn(listOf(sub))
        whenever(sender.send(any(), any())).thenReturn(PushSendResult.GONE)

        mvc.post("/push/test") {
            authHeaders().forEach { header(it.first, it.second) }
        }.andExpect {
            status { isOk() }
            jsonPath("$.sent") { value(0) }
        }
        verify(subscriptions).delete(sub)
    }

    @Test
    fun testPushFailedSendCountsNothing() {
        auth()
        val sub = PushSubscriptionEntity(userId = uid, endpoint = "https://push.example.com/s")
        whenever(subscriptions.findByUserId(uid)).thenReturn(listOf(sub))
        whenever(sender.send(any(), any())).thenReturn(PushSendResult.FAILED)

        mvc.post("/push/test") {
            authHeaders().forEach { header(it.first, it.second) }
        }.andExpect {
            status { isOk() }
            jsonPath("$.sent") { value(0) }
        }
    }

    @Test
    fun testPushWithNoSubscriptionsSendsNowhere() {
        auth()
        whenever(subscriptions.findByUserId(uid)).thenReturn(emptyList())

        mvc.post("/push/test") {
            authHeaders().forEach { header(it.first, it.second) }
        }.andExpect {
            status { isOk() }
            jsonPath("$.sent") { value(0) }
        }
    }
}
