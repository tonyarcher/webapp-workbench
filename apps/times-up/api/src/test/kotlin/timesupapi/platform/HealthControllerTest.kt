package timesupapi.platform
import org.junit.jupiter.api.Test
import org.springframework.test.web.servlet.get
import kotlin.test.assertEquals

class HealthControllerTest : WebSliceTestBase() {
    @Test
    fun healthzOkWithoutToken() {
        val result = mvc.get("/healthz").andReturn()
        assertEquals(200, result.response.status)
        assertEquals("""{"ok":true}""", result.response.contentAsString)
    }
}
