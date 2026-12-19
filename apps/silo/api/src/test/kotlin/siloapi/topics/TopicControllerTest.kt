package siloapi.topics

import org.mockito.kotlin.any
import org.mockito.kotlin.eq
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
import siloapi.web.ApiException
import siloapi.web.ErrorAdvice
import java.time.Instant
import java.util.UUID
import kotlin.test.Test
import kotlin.test.assertFailsWith

class TopicControllerTest {
    private val starter: TopicStarterService = mock()
    private val signals: TopicSignalService = mock()
    private val userId: UUID = UUID.fromString("11111111-1111-1111-1111-111111111111")
    private val mvc: MockMvc = MockMvcBuilders.standaloneSetup(TopicController(starter, signals) { userId })
        .setControllerAdvice(ErrorAdvice())
        .build()

    private val topic = StarterTopicJson("phrase:ocean warming", "Ocean warming", 2, 2, listOf("One"), 3.5)
    private val signal = TopicSignalJson(
        "phrase:ocean warming",
        "Ocean warming",
        "more",
        "supportive",
        Instant.parse("2026-12-18T12:00:00Z"),
        Instant.parse("2026-12-18T12:00:00Z"),
    )

    @Test
    fun publicStarterDefaultsLimitAndReturnsTopics() {
        whenever(starter.starter(null, 24)).thenReturn(listOf(topic))
        mvc.perform(get("/topics/starter").header("X-Api-Version", "1"))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$[0].topicKey").value("phrase:ocean warming"))
            .andExpect(jsonPath("$[0].label").value("Ocean warming"))
            .andExpect(jsonPath("$[0].articleCount").value(2))
            .andExpect(jsonPath("$[0].sampleTitles[0]").value("One"))
    }

    @Test
    fun myStarterUsesCurrentUserAndClampsLimit() {
        whenever(starter.starter(userId, 60)).thenReturn(listOf(topic))
        mvc.perform(get("/users/me/topic-starter?limit=999").header("X-Api-Version", "1"))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$[0].topicKey").value("phrase:ocean warming"))
    }

    @Test
    fun listsAndSavesAndClearsSignals() {
        whenever(signals.list(userId)).thenReturn(listOf(signal))
        whenever(signals.save(eq(userId), any())).thenReturn(signal)
        mvc.perform(get("/users/me/topic-signals").header("X-Api-Version", "1"))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$[0].volume").value("more"))
        mvc.perform(
            put("/users/me/topic-signals")
                .header("X-Api-Version", "1")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """{"topicKey":"phrase:ocean warming","label":"Ocean warming","volume":"more","framing":"supportive","body":"forbidden","summary":"forbidden","excerpt":"forbidden"}""",
                ),
        ).andExpect(status().isOk)
            .andExpect(jsonPath("$.framing").value("supportive"))
            .andExpect(jsonPath("$.body").doesNotExist())
            .andExpect(jsonPath("$.summary").doesNotExist())
            .andExpect(jsonPath("$.excerpt").doesNotExist())
        mvc.perform(
            delete("/users/me/topic-signals")
                .param("topicKey", "phrase:ocean warming")
                .header("X-Api-Version", "1"),
        ).andExpect(status().isNoContent)
    }

    @Test
    fun invalidSignalReturns400Envelope() {
        whenever(
            signals.save(eq(userId), any()),
        ).thenThrow(ApiException(org.springframework.http.HttpStatus.BAD_REQUEST, "invalid volume"))
        mvc.perform(
            put("/users/me/topic-signals")
                .header("X-Api-Version", "1")
                .contentType(MediaType.APPLICATION_JSON)
                .content("""{"topicKey":"word:ocean","label":"Ocean","volume":"bad"}"""),
        ).andExpect(status().isBadRequest)
            .andExpect(jsonPath("$.error").value("invalid volume"))
    }

    @Test
    fun publicStarterDoesNotExposeInternalChannel() {
        whenever(starter.starter(null, 24)).thenReturn(listOf(topic.copy(channel = "example.test")))
        mvc.perform(get("/topics/starter").header("X-Api-Version", "1"))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$[0].channel").doesNotExist())
    }

    @Test
    fun defaultCurrentUserLambdaDelegatesToCurrentUser() {
        val controller = TopicController(starter, signals)
        val field = TopicController::class.java.getDeclaredField("currentUserId")
        field.isAccessible = true
        @Suppress("UNCHECKED_CAST")
        val supplier = field.get(controller) as () -> UUID
        assertFailsWith<ApiException> { supplier() }
    }
}
