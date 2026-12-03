package userapi.web

import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import org.springframework.context.annotation.Import
import org.springframework.test.context.TestPropertySource
import org.springframework.test.context.bean.override.mockito.MockitoBean
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.options
import userapi.Settings
import userapi.accounts.AccountServices
import userapi.settingsForTest
import javax.sql.DataSource
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

@WebMvcTest(HealthController::class)
@Import(
    SecurityConfig::class,
    RequestIdFilter::class,
    HealthController::class,
    ErrorAdvice::class,
)
@TestPropertySource(properties = ["CORS_ALLOWED_ORIGINS=https://cdn.example.com, https://app.example.com"])
class CorsWebTest {
    @Configuration
    class TestBeans {
        @Bean
        fun settings(): Settings = settingsForTest(cookieSecure = false)
    }

    @Autowired
    private lateinit var mvc: MockMvc

    @MockitoBean
    private lateinit var dataSource: DataSource

    @MockitoBean
    private lateinit var accounts: AccountServices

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
