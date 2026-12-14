package siloapi.interests

import org.mockito.kotlin.mock
import org.mockito.kotlin.whenever
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.status
import org.springframework.test.web.servlet.setup.MockMvcBuilders
import siloapi.web.ErrorAdvice
import kotlin.test.Test

class AggregatedInterestsControllerTest {
    private val service: AggregatedInterestsService = mock()
    private val mvc: MockMvc = MockMvcBuilders.standaloneSetup(AggregatedInterestsController(service))
        .setControllerAdvice(ErrorAdvice())
        .build()

    @Test
    fun aggregatedRouteReturnsAnonAggregate() {
        whenever(service.aggregated()).thenReturn(
            AggregatedInterestContext(
                interests = listOf(InterestNode("hashtag", "ocean", "Ocean", 3.0, "aggregated", true)),
                mutedKeys = emptyList(),
                sourceRefs = listOf(
                    SourceRef("times-up-article", "a1", "https://example.com/a1", "Story", null, 4.0, "lane", "ocean"),
                ),
            ),
        )
        mvc.perform(get("/interests/aggregated").header("X-Api-Version", "1"))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.interests[0].key").value("ocean"))
            .andExpect(jsonPath("$.interests[0].weight").value(3.0))
            .andExpect(jsonPath("$.sourceRefs[0].sourceId").value("a1"))
            .andExpect(jsonPath("$.mutedKeys.length()").value(0))
    }

    @Test
    fun aggregatedRouteRequiresApiVersion() {
        mvc.perform(get("/interests/aggregated"))
            .andExpect(status().isNotFound)
    }
}
