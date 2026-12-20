package siloapi.web

import org.junit.jupiter.api.Test
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.status
import org.springframework.test.web.servlet.setup.MockMvcBuilders

class CapabilitiesControllerTest {
    private val mvc: MockMvc = MockMvcBuilders.standaloneSetup(CapabilitiesController()).build()

    @Test
    fun `serves capabilities unversioned`() {
        mvc.perform(get("/capabilities"))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.service").value("silo"))
            .andExpect(jsonPath("$.apiVersions[0]").value(1))
            .andExpect(jsonPath("$.features").isArray)
    }
}
