package siloapi.stats

import org.junit.jupiter.api.Test
import org.mockito.kotlin.mock
import org.mockito.kotlin.whenever
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.status
import org.springframework.test.web.servlet.setup.MockMvcBuilders
import siloapi.web.ErrorAdvice

class SiloStatsControllerTest {
    private val service: SiloStatsService = mock()
    private val mvc: MockMvc = MockMvcBuilders.standaloneSetup(
        SiloStatsController(service) { "test-token" },
    ).setControllerAdvice(ErrorAdvice()).build()

    @Test
    fun `rejects missing token`() {
        mvc.perform(get("/internal/stats")).andExpect(status().isUnauthorized)
    }

    @Test
    fun `returns stats shape for valid token`() {
        whenever(service.stats()).thenReturn(
            SiloStats(
                feeds = TableCount(rows = 2, estimatedBytes = 512),
                articles = TableCount(rows = 10, estimatedBytes = 5120),
                interestNodes = TableCount(rows = 3, estimatedBytes = 576),
                interestSignals = TableCount(rows = 3, estimatedBytes = 480),
                interestMutes = TableCount(rows = 1, estimatedBytes = 96),
                sourceRefs = TableCount(rows = 4, estimatedBytes = 1280),
                interestContexts = TableCount(rows = 1, estimatedBytes = 64),
                perUser = PerUserStats(
                    interests = UserRowStats(users = 1, maxRows = 3, avgRows = 3.0),
                    signals = UserRowStats(users = 1, maxRows = 3, avgRows = 3.0),
                    mutes = UserRowStats(users = 1, maxRows = 1, avgRows = 1.0),
                    sourceRefs = UserRowStats(users = 1, maxRows = 4, avgRows = 4.0),
                ),
            ),
        )

        mvc.perform(get("/internal/stats").header("X-Silo-Token", "test-token"))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.feeds.rows").value(2))
            .andExpect(jsonPath("$.articles.estimatedBytes").value(5120))
            .andExpect(jsonPath("$.perUser.interests.maxRows").value(3))
            .andExpect(jsonPath("$.budgets.maxArticles").value(MAX_ARTICLES))
            .andExpect(jsonPath("$.lastPruneAt").doesNotExist())
    }
}
