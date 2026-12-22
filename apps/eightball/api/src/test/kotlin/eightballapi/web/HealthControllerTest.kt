package eightballapi.web

import org.junit.jupiter.api.Test
import org.springframework.test.web.servlet.get
import kotlin.test.assertEquals

class HealthControllerTest : WebSliceTestBase() {
    @Test
    fun healthzIsOk() {
        val res = mvc.get("/healthz").andReturn()
        assertEquals(200, res.response.status)
        assertEquals("""{"ok":true}""", res.response.contentAsString)
    }

    @Test
    fun readyzIsOk() {
        val res = mvc.get("/readyz").andReturn()
        assertEquals(200, res.response.status)
        assertEquals("""{"ok":true}""", res.response.contentAsString)
    }
}
