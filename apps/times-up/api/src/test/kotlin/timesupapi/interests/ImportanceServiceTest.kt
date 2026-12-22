package timesupapi.interests

import org.junit.jupiter.api.Test
import org.junit.jupiter.api.extension.ExtendWith
import org.mockito.Mock
import org.mockito.junit.jupiter.MockitoExtension
import org.mockito.kotlin.any
import org.mockito.kotlin.anyOrNull
import org.mockito.kotlin.eq
import org.mockito.kotlin.times
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import timesupapi.ai.AiService
import timesupapi.ai.SummaryLength
import java.util.UUID
import kotlin.test.assertEquals

@ExtendWith(MockitoExtension::class)
class ImportanceServiceTest {
    @Mock
    lateinit var ai: AiService

    private val userId = UUID.randomUUID()

    @Mock
    lateinit var flags: InterestFlagsService

    private val service by lazy { ImportanceService(ai, flags) }

    @org.junit.jupiter.api.BeforeEach
    fun stubDefaultFlags() {
        whenever(flags.flags()).thenReturn(InterestFlags(true, true, true, true))
    }

    private fun input(title: String = "Energy story") = ImportanceInput(
        articleId = "a1",
        title = title,
        excerpt = "about energy policy",
        interests = listOf("Energy"),
    )

    private fun stubAi(answer: String) {
        whenever(ai.summarize(eq(userId), anyOrNull(), any(), eq(SummaryLength.BRIEF), any())).thenReturn(answer)
    }

    @Test
    fun `parses the numeric score from the model answer`() {
        stubAi("importance: 0.8")
        val result = service.score(userId, listOf(input()))
        assertEquals(0.8, result.single().score, 1e-9)
        assertEquals("Energy", result.single().matchedInterest)
    }

    @Test
    fun `clamps scores above one and defaults when no number appears`() {
        stubAi("1.7")
        assertEquals(1.0, service.score(userId, listOf(input())).single().score, 1e-9)
        stubAi("no idea")
        val other = input("Other").copy(articleId = "a2")
        assertEquals(0.5, service.score(userId, listOf(other)).single().score, 1e-9)
    }

    @Test
    fun `falls back to interest hits when the model call fails`() {
        whenever(ai.summarize(eq(userId), anyOrNull(), any(), eq(SummaryLength.BRIEF), any()))
            .thenThrow(RuntimeException("model down"))
        val result = service.score(userId, listOf(input()))
        assertEquals(1.0, result.single().score, 1e-9)
    }

    @Test
    fun `caches by article and interest fingerprint`() {
        stubAi("0.3")
        service.score(userId, listOf(input()))
        service.score(userId, listOf(input()))
        verify(ai, times(1)).summarize(eq(userId), anyOrNull(), any(), eq(SummaryLength.BRIEF), any())
    }

    @Test
    fun `parses formatted scale and fraction replies`() {
        stubAi("scale 0.0-1.0: 0.8")
        assertEquals(0.8, service.score(userId, listOf(input())).single().score, 1e-9)
        stubAi("8/10")
        val other = input().copy(articleId = "a2")
        assertEquals(0.8, service.score(userId, listOf(other)).single().score, 1e-9)
    }

    @Test
    fun `matched interest is null when nothing matches`() {
        stubAi("0.4")
        val miss = ImportanceInput("a9", "Cooking show", "recipes", listOf("Energy"))
        val scored = service.score(userId, listOf(miss)).single()
        assertEquals(null, scored.matchedInterest)
    }

    @Test
    fun `fallback with no interests scores zero`() {
        whenever(ai.summarize(eq(userId), anyOrNull(), any(), eq(SummaryLength.BRIEF), any()))
            .thenThrow(RuntimeException("model down"))
        val bare = ImportanceInput("a8", "Energy story", "about energy", emptyList())
        val scored = service.score(userId, listOf(bare)).single()
        assertEquals(0.0, scored.score, 1e-9)
        assertEquals(null, scored.matchedInterest)
    }

    @Test
    fun `model budget exhaustion falls back without another model call`() {
        stubAi("0.9")
        whenever(flags.flags()).thenReturn(
            InterestFlags(true, true, true, true, maxImportanceCallsPerDay = 1),
        )
        val first = service.score(userId, listOf(input())).single()
        val secondInput = ImportanceInput("a2", "Cooking show", "recipes", listOf("Energy"))
        val second = service.score(userId, listOf(secondInput)).single()

        assertEquals(0.9, first.score, 1e-9)
        assertEquals(0.0, second.score, 1e-9)
        verify(ai, times(1)).summarize(eq(userId), anyOrNull(), any(), eq(SummaryLength.BRIEF), any())
    }
}
