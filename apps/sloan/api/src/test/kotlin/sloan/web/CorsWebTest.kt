package sloan.web

import org.junit.jupiter.api.Test
import org.springframework.test.web.servlet.get
import org.springframework.test.web.servlet.options
import kotlin.test.assertEquals
import kotlin.test.assertNull

class CorsWebTest : WebSliceTestBase() {
    @Test
    fun allowedOriginPreflightSucceeds() {
        val result = mvc.options("/healthz") {
            header("Origin", "https://cdn.example.com")
            header("Access-Control-Request-Method", "GET")
        }.andReturn()
        assertEquals(200, result.response.status)
        assertEquals("https://cdn.example.com", result.response.getHeader("Access-Control-Allow-Origin"))
    }

    @Test
    fun allowedOriginSimpleRequestEchoes() {
        val result = mvc.get("/healthz") {
            header("Origin", "https://app.example.com")
        }.andReturn()
        assertEquals(200, result.response.status)
        assertEquals("https://app.example.com", result.response.getHeader("Access-Control-Allow-Origin"))
    }

    @Test
    fun disallowedOriginAddsNoCorsHeader() {
        val result = mvc.get("/healthz") {
            header("Origin", "https://evil.example.com")
        }.andReturn()
        assertNull(result.response.getHeader("Access-Control-Allow-Origin"))
    }
}
