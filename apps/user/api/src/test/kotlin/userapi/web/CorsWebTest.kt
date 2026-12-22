package userapi.web

import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.options
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class CorsWebTest : WebSliceTestBase() {

    @Test
    fun allowedOriginPreflightSucceeds() {
        val response = mvc.perform(
            options("/healthz")
                .header("Origin", "https://cdn.example.com")
                .header("Access-Control-Request-Method", "GET"),
        ).andReturn().response
        assertEquals(200, response.status)
        assertEquals("https://cdn.example.com", response.getHeader("Access-Control-Allow-Origin"))
    }

    @Test
    fun allowedOriginSimpleRequestEchoes() {
        val response = mvc.perform(
            get("/healthz").header("Origin", "https://app.example.com"),
        ).andReturn().response
        assertEquals(200, response.status)
        assertEquals("https://app.example.com", response.getHeader("Access-Control-Allow-Origin"))
    }

    @Test
    fun disallowedOriginAddsNoCorsHeader() {
        val response = mvc.perform(
            get("/healthz").header("Origin", "https://evil.example.com"),
        ).andReturn().response
        assertNull(response.getHeader("Access-Control-Allow-Origin"))
    }
}
