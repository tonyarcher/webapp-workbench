package timesupapi.push

import org.junit.jupiter.api.Test
import org.mockito.kotlin.any
import org.mockito.kotlin.whenever
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.TestConfiguration
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Import
import org.springframework.security.oauth2.jwt.Jwt
import org.springframework.security.oauth2.jwt.JwtDecoder
import org.springframework.test.context.bean.override.mockito.MockitoBean
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.get
import timesupapi.feeds.UserEntity
import timesupapi.feeds.UserRepo
import timesupapi.platform.IdentityUser
import timesupapi.platform.RequestIdFilter
import timesupapi.platform.SecurityConfig
import java.util.UUID

@TestConfiguration
class PushVapidDisabledConfig {
    @Bean
    fun vapidSettings(): VapidSettings = VapidSettings("", "", "mailto:times-up@localhost")
}

@WebMvcTest(PushController::class)
@Import(SecurityConfig::class, RequestIdFilter::class, IdentityUser::class, PushVapidDisabledConfig::class)
class PushControllerDisabledTest {
    @Autowired lateinit var mvc: MockMvc

    @MockitoBean lateinit var decoder: JwtDecoder

    @MockitoBean lateinit var users: UserRepo

    @MockitoBean lateinit var subscriptionsService: PushSubscriptionService

    @MockitoBean lateinit var subscriptions: PushSubscriptionRepo

    @MockitoBean lateinit var sender: PushSender

    @Test
    fun vapidPublicKeyAnswers404WhenPushUnconfigured() {
        whenever(decoder.decode(any())).thenReturn(
            Jwt.withTokenValue("tok")
                .header("alg", "RS256")
                .claim("sub", "u1")
                .claim("preferred_username", "alice")
                .claim("aud", listOf("times-up"))
                .build(),
        )
        whenever(users.findBySubject("u1")).thenReturn(
            UserEntity(id = UUID.randomUUID(), label = "identity", subject = "u1", username = "alice"),
        )

        mvc.get("/push/vapid-public-key") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
        }.andExpect { status { isNotFound() } }
    }
}
