package timesupapi.webhooks

import org.junit.jupiter.api.Test
import org.mockito.kotlin.any
import org.mockito.kotlin.eq
import org.mockito.kotlin.whenever
import org.springframework.http.MediaType
import org.springframework.security.oauth2.jwt.Jwt
import org.springframework.test.web.servlet.delete
import org.springframework.test.web.servlet.get
import org.springframework.test.web.servlet.patch
import org.springframework.test.web.servlet.post
import timesupapi.feeds.UserEntity
import timesupapi.platform.WebSliceTestBase
import java.util.UUID

private fun hooksJwt(sub: String): Jwt = Jwt.withTokenValue("tok")
    .header("alg", "RS256")
    .claim("sub", sub)
    .claim("preferred_username", "alice")
    .claim("aud", listOf("times-up"))
    .build()

class WebhooksControllerTest : WebSliceTestBase() {
    private val uid: UUID = UUID.randomUUID()
    private val hookId: UUID = UUID.randomUUID()

    private fun stubAuth() {
        whenever(decoder.decode(any())).thenReturn(hooksJwt("u1"))
        whenever(users.findBySubject("u1")).thenReturn(
            UserEntity(id = uid, label = "identity", subject = "u1", username = "alice"),
        )
    }

    private fun hookJson() = WebhookJson(
        id = hookId.toString(),
        url = "https://hooks.example.com/x",
        events = listOf("board.entry_added"),
        boardId = null,
        enabled = true,
        createdAt = 1000L,
    )

    @Test
    fun listReturnsHooks() {
        stubAuth()
        whenever(webhooksService.list(uid)).thenReturn(listOf(hookJson()))
        mvc.get("/webhooks") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
        }.andExpect {
            status { isOk() }
            jsonPath("$[0].url") { value("https://hooks.example.com/x") }
        }
    }

    @Test
    fun createReturnsSecretOnce() {
        stubAuth()
        whenever(webhooksService.create(eq(uid), any())).thenReturn(WebhookCreatedJson(hookJson(), "sekret"))
        mvc.post("/webhooks") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
            contentType = MediaType.APPLICATION_JSON
            content = """{"url":"https://hooks.example.com/x","events":["board.entry_added"]}"""
        }.andExpect {
            status { isOk() }
            jsonPath("$.secret") { value("sekret") }
        }
    }

    @Test
    fun updateReturnsHook() {
        stubAuth()
        whenever(webhooksService.update(eq(uid), eq(hookId), any())).thenReturn(hookJson())
        mvc.patch("/webhooks/$hookId") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
            contentType = MediaType.APPLICATION_JSON
            content = """{"enabled":false}"""
        }.andExpect {
            status { isOk() }
            jsonPath("$.enabled") { value(true) }
        }
    }

    @Test
    fun deliveriesAndDeleteRoutes() {
        stubAuth()
        whenever(webhooksService.deliveryLog(uid, hookId)).thenReturn(emptyList())
        mvc.get("/webhooks/$hookId/deliveries") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
        }.andExpect {
            status { isOk() }
        }
        mvc.delete("/webhooks/$hookId") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
        }.andExpect {
            status { isOk() }
        }
    }
}
