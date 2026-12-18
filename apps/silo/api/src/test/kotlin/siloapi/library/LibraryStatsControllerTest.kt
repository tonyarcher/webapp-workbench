package siloapi.library

import org.mockito.kotlin.mock
import org.mockito.kotlin.whenever
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.status
import org.springframework.test.web.servlet.setup.MockMvcBuilders
import siloapi.web.ErrorAdvice
import java.time.Instant
import kotlin.test.Test
import kotlin.test.assertEquals

class LibraryStatsControllerTest {
    private val pruner: LibraryPruner = mock()
    private val mvc: MockMvc = MockMvcBuilders.standaloneSetup(LibraryStatsController(pruner, { "test-token" }))
        .setControllerAdvice(ErrorAdvice())
        .build()
    private val now = Instant.parse("2026-12-18T12:00:00Z")
    private val stats = LibraryPruneStats(
        articlesPruned = 3L,
        feedsPruned = 2L,
        lastRunArticles = 1,
        lastRunFeeds = 1,
        lastPrunedAt = now,
        articleRetentionDays = 30L,
        maxArticles = 100_000L,
        maxFeeds = 5_000L,
    )

    @Test
    fun `requires the service token`() {
        mvc.perform(get("/internal/stats").header("X-Api-Version", "1"))
            .andExpect(status().isUnauthorized)
            .andExpect(jsonPath("$.error").value("unauthorized"))
    }

    @Test
    fun `returns prune counters`() {
        whenever(pruner.stats()).thenReturn(stats)
        mvc.perform(
            get("/internal/stats")
                .header("X-Silo-Token", "test-token")
                .header("X-Api-Version", "1"),
        ).andExpect(status().isOk)
            .andExpect(jsonPath("$.articlesPruned").value(3))
            .andExpect(jsonPath("$.feedsPruned").value(2))
            .andExpect(jsonPath("$.lastRunArticles").value(1))
            .andExpect(jsonPath("$.lastRunFeeds").value(1))
            .andExpect(jsonPath("$.lastPrunedAt").value(now.toString()))
            .andExpect(jsonPath("$.articleRetentionDays").value(30))
            .andExpect(jsonPath("$.maxArticles").value(100_000))
            .andExpect(jsonPath("$.maxFeeds").value(5_000))
    }

    @Test
    fun `default token supplier reads the environment`() {
        val controller = LibraryStatsController(pruner)
        val field = LibraryStatsController::class.java.getDeclaredField("configuredToken")
        field.isAccessible = true
        @Suppress("UNCHECKED_CAST")
        val supplier = field.get(controller) as () -> String
        assertEquals(System.getenv("SILO_TOKEN").orEmpty(), supplier())
    }
}
