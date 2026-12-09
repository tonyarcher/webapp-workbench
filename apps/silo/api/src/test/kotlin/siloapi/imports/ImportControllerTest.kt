package siloapi.imports

import org.mockito.kotlin.mock
import org.springframework.http.MediaType
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.status
import org.springframework.test.web.servlet.setup.MockMvcBuilders
import siloapi.web.ErrorAdvice
import kotlin.test.Test

class ImportControllerTest {
    private val service: ImportService = mock()
    private val mvc: MockMvc = MockMvcBuilders.standaloneSetup(ImportController(service))
        .setControllerAdvice(ErrorAdvice())
        .build()

    private val body = """{"feeds":[{"xmlUrl":"https://x/feed.xml","title":"X"}],"articles":[]}"""

    @Test
    fun blankTokenEnvRejectsWith503() {
        mvc.perform(post("/internal/import").contentType(MediaType.APPLICATION_JSON).content(body))
            .andExpect(status().isServiceUnavailable)
            .andExpect(jsonPath("$.error").value("silo token not configured"))
    }
}
