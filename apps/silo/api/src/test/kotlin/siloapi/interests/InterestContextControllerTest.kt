package siloapi.interests

import org.junit.jupiter.api.Test
import org.mockito.kotlin.mock
import org.mockito.kotlin.whenever
import org.springframework.http.MediaType
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.status
import org.springframework.test.web.servlet.setup.MockMvcBuilders
import siloapi.web.ErrorAdvice
import java.time.Instant
import java.util.UUID
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

class InterestContextControllerTest {
    private val service: InterestContextService = mock()
    private val userId = UUID.fromString("11111111-1111-1111-1111-111111111111")
    private val otherUserId = UUID.fromString("22222222-2222-2222-2222-222222222222")
    private val mvc: MockMvc = MockMvcBuilders.standaloneSetup(
        InterestContextController(service, { userId }, { "test-token" }),
    ).setControllerAdvice(ErrorAdvice()).build()

    @Test
    fun `reads only the authenticated user context`() {
        val context = sampleContext(userId)
        whenever(service.contextFor(userId)).thenReturn(context)

        mvc.perform(
            get("/users/me/interest-context")
                .header("X-Api-Version", "1")
                .header("Authorization", "Bearer token"),
        ).andExpect(status().isOk)
            .andExpect(jsonPath("$.userId").value(userId.toString()))
            .andExpect(jsonPath("$.interests[0].key").value("energy"))
            .andExpect(jsonPath("$.sourceRefs[0].sourceId").value("article-1"))
    }

    @Test
    fun `missing context returns an empty context for the authenticated user`() {
        whenever(service.contextFor(userId)).thenReturn(emptyContext(userId))

        mvc.perform(
            get("/users/me/interest-context")
                .header("X-Api-Version", "1")
                .header("Authorization", "Bearer token"),
        ).andExpect(status().isOk)
            .andExpect(jsonPath("$.userId").value(userId.toString()))
            .andExpect(jsonPath("$.builtAt").doesNotExist())
            .andExpect(jsonPath("$.interests.length()").value(0))
            .andExpect(jsonPath("$.sourceRefs.length()").value(0))
    }

    @Test
    fun `service write rejects a missing token`() {
        mvc.perform(
            put("/internal/users/$userId/interest-context")
                .contentType(MediaType.APPLICATION_JSON)
                .content(writeBody(userId)),
        ).andExpect(status().isUnauthorized)
    }

    @Test
    fun `service write replaces only the path user context`() {
        whenever(service.replace(userId, sampleInput(userId))).thenReturn(sampleContext(userId))

        mvc.perform(
            put("/internal/users/$userId/interest-context")
                .header("X-Silo-Token", "test-token")
                .header("X-Api-Version", "1")
                .contentType(MediaType.APPLICATION_JSON)
                .content(writeBody(userId)),
        ).andExpect(status().isOk)
            .andExpect(jsonPath("$.userId").value(userId.toString()))
    }

    @Test
    fun `service write rejects another user context`() {
        mvc.perform(
            put("/internal/users/$otherUserId/interest-context")
                .header("X-Silo-Token", "test-token")
                .header("X-Api-Version", "1")
                .contentType(MediaType.APPLICATION_JSON)
                .content(writeBody(userId)),
        ).andExpect(status().isBadRequest)
    }

    private fun sampleInput(owner: UUID): InterestContextInput = InterestContextInput(
        userId = owner.toString(),
        builtAt = Instant.parse("2026-12-13T12:00:00Z"),
        interests = listOf(
            InterestInput(kind = "TOPIC", key = "energy", label = "Energy", weight = 2.5, origin = "import"),
        ),
        mutedKeys = listOf("sports"),
        sourceRefs = listOf(
            SourceRefInput(
                sourceKind = "timesup_article",
                sourceId = "article-1",
                url = "https://example.test/story",
                title = "Energy story",
                publishedAt = Instant.parse("2026-12-13T11:00:00Z"),
                score = 1.25,
                reason = "matched interest: Energy",
                interestKey = "energy",
            ),
        ),
    )

    private fun sampleContext(owner: UUID): InterestContext = InterestContext(
        userId = owner,
        builtAt = Instant.parse("2026-12-13T12:00:00Z"),
        interests = sampleInput(owner).interests.map {
            InterestNode(it.kind, it.key, it.label, it.weight, it.origin, true)
        },
        mutedKeys = listOf("sports"),
        sourceRefs = sampleInput(owner).sourceRefs.map {
            SourceRef(it.sourceKind, it.sourceId, it.url, it.title, it.publishedAt, it.score, it.reason, it.interestKey)
        },
    )

    private fun emptyContext(owner: UUID): InterestContext = InterestContext(
        userId = owner,
        builtAt = null,
        interests = emptyList(),
        mutedKeys = emptyList(),
        sourceRefs = emptyList(),
    )

    private fun writeBody(owner: UUID): String =
        """{"userId":"$owner","builtAt":"2026-12-13T12:00:00Z","interests":[{"kind":"TOPIC","key":"energy","label":"Energy","weight":2.5,"origin":"import"}],"mutedKeys":["sports"],"sourceRefs":[{"sourceKind":"timesup_article","sourceId":"article-1","url":"https://example.test/story","title":"Energy story","publishedAt":"2026-12-13T11:00:00Z","score":1.25,"reason":"matched interest: Energy","interestKey":"energy"}]}"""

    @Test
    fun `service write rejects an invalid path user id`() {
        mvc.perform(
            put("/internal/users/not-a-uuid/interest-context")
                .header("X-Silo-Token", "test-token")
                .contentType(MediaType.APPLICATION_JSON)
                .content(writeBody(userId)),
        ).andExpect(status().isBadRequest)
    }

    @Test
    fun `default current user lambda delegates to CurrentUser`() {
        val controller = InterestContextController(service)
        val field = InterestContextController::class.java.getDeclaredField("currentUserId")
        field.isAccessible = true
        @Suppress("UNCHECKED_CAST")
        val supplier = field.get(controller) as () -> UUID
        assertFailsWith<siloapi.web.ApiException> { supplier() }
    }

    @Test
    fun `service write rejects an over-cap snapshot`() {
        val realService = InterestContextService(mock(), mock(), mock(), mock(), mock())
        val capMvc = MockMvcBuilders.standaloneSetup(
            InterestContextController(realService, { userId }, { "test-token" }),
        ).setControllerAdvice(ErrorAdvice()).build()
        val interests = (1..501).joinToString(",") {
            """{"kind":"TOPIC","key":"k$it","label":"K$it","weight":1.0,"origin":"import","enabled":true}"""
        }
        capMvc.perform(
            put("/internal/users/$userId/interest-context")
                .header("X-Silo-Token", "test-token")
                .contentType(MediaType.APPLICATION_JSON)
                .content("""{"userId":"$userId","interests":[$interests],"mutedKeys":[],"sourceRefs":[]}"""),
        ).andExpect(status().isBadRequest)
            .andExpect(jsonPath("$.error").value("too many interests"))
    }

    @Test
    fun `internal export returns stored context`() {
        whenever(service.exportFor(userId)).thenReturn(sampleContext(userId))
        mvc.perform(get("/internal/users/$userId/interest-context").header("X-Silo-Token", "test-token"))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.userId").value(userId.toString()))
    }

    @Test
    fun `internal delete requires token and delegates`() {
        mvc.perform(delete("/internal/users/$userId/interest-context")).andExpect(status().isUnauthorized)
        mvc.perform(delete("/internal/users/$userId/interest-context").header("X-Silo-Token", "test-token"))
            .andExpect(status().isOk)
        org.mockito.kotlin.verify(service).delete(userId)
    }

    @Test
    fun `feedback requires token and delegates`() {
        val body = """{"kind":"topic","key":"climate","action":"more"}"""
        mvc.perform(
            put("/internal/users/$userId/interest-feedback")
                .contentType(MediaType.APPLICATION_JSON)
                .content(body),
        ).andExpect(status().isUnauthorized)
        mvc.perform(
            put("/internal/users/$userId/interest-feedback")
                .header("X-Silo-Token", "test-token")
                .contentType(MediaType.APPLICATION_JSON)
                .content(body),
        ).andExpect(status().isOk)
        org.mockito.kotlin.verify(service).recordFeedback(org.mockito.kotlin.eq(userId), org.mockito.kotlin.any())
    }
}
