package userapi.web
import org.junit.jupiter.api.Test
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class ApiRootControllerTest : WebSliceTestBase() {

    @Test
    fun rootOkWithoutSession() {
        val response = mvc.perform(get("/")).andReturn().response
        assertEquals(200, response.status)
        val body = response.contentAsString
        assertTrue(body.contains("\"_links\""))
        assertTrue(body.contains("\"self\""))
        assertTrue(body.contains("/v3/api-docs"))
        assertTrue(body.contains("/swagger-ui.html"))
    }

    @Test
    fun rootHalContentType() {
        val response = mvc.perform(get("/").accept("application/hal+json")).andReturn().response
        assertEquals(200, response.status)
        assertTrue(response.contentType?.contains("hal") == true)
    }

    @Test
    fun rootJsonAlsoHasLinks() {
        val response = mvc.perform(get("/").accept("application/json")).andReturn().response
        assertEquals(200, response.status)
        assertTrue(response.contentAsString.contains("\"_links\""))
    }
}
