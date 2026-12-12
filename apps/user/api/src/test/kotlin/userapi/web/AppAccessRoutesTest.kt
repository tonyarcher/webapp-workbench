package userapi.web

import com.fasterxml.jackson.databind.ObjectMapper
import org.mockito.kotlin.mock
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import org.springframework.context.annotation.Import
import org.springframework.test.annotation.DirtiesContext
import org.springframework.test.web.servlet.MockMvc
import userapi.Settings
import userapi.accounts.AccountServices
import userapi.domain.ADMIN_APP
import userapi.http.FakeAccountStore
import userapi.http.FakeAppAccessStore
import userapi.http.PlainHasher
import userapi.http.TestCookies
import userapi.http.bodyText
import userapi.http.deleteWithCookies
import userapi.http.expectStatus
import userapi.http.getWithCookies
import userapi.http.postJson
import userapi.settingsForTest
import java.time.Clock
import java.time.Instant
import java.time.ZoneOffset
import java.util.UUID
import javax.sql.DataSource
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

@WebMvcTest(AppAccessController::class, AccountController::class)
@Import(
    SecurityConfig::class,
    RequestIdFilter::class,
    AccountController::class,
    AppAccessController::class,
    ErrorAdvice::class,
)
@DirtiesContext(classMode = DirtiesContext.ClassMode.AFTER_EACH_TEST_METHOD)
class AppAccessRoutesTest {
    @Configuration
    class TestBeans {
        @Bean
        fun settings(): Settings = settingsForTest(cookieSecure = false)

        @Bean
        fun clock(): Clock = Clock.fixed(Instant.parse("2026-09-11T17:00:00Z"), ZoneOffset.UTC)

        @Bean
        fun dataSource(): DataSource = mock()

        @Bean
        fun fakeAccounts(): FakeAccountStore = FakeAccountStore()

        @Bean
        fun fakeAccess(accounts: FakeAccountStore): FakeAppAccessStore =
            FakeAppAccessStore { name -> accounts.findByUsername(name)?.id }

        @Bean
        fun services(clock: Clock, accounts: FakeAccountStore, access: FakeAppAccessStore): AccountServices =
            AccountServices(
                store = accounts,
                hasher = PlainHasher(),
                limiter = testLimiter(limit = 100),
                clock = clock,
                appAccess = access,
            )
    }

    @Autowired
    private lateinit var mvc: MockMvc

    @Autowired
    private lateinit var mapper: ObjectMapper

    @Autowired
    private lateinit var accounts: FakeAccountStore

    @Autowired
    private lateinit var access: FakeAppAccessStore

    @Test
    fun meAccessRequiresSession() {
        val result = mvc.getWithCookies(TestCookies(), "/me/access?app=schema-docs")
        assertEquals(401, result.response.status)
    }

    @Test
    fun meAccessForbiddenWithoutGrant() {
        val cookies = signedIn("alice")
        val result = mvc.getWithCookies(cookies, "/me/access?app=schema-docs")
        assertEquals(403, result.response.status)
    }

    @Test
    fun meAccessOkWithGrant() {
        val cookies = signedIn("alice")
        access.put(userId("alice"), "alice", "schema-docs", "editor")
        val result = mvc.getWithCookies(cookies, "/me/access?app=schema-docs")
        result.expectStatus(200)
        assertTrue(result.bodyText().contains(""""role":"editor""""))
    }

    @Test
    fun meAccessInvalidAppIsBadRequest() {
        val cookies = signedIn("alice")
        val result = mvc.getWithCookies(cookies, "/me/access?app=..%2Fetc")
        assertEquals(400, result.response.status)
    }

    @Test
    fun adminEndpointsRequireAdminRole() {
        val cookies = signedIn("alice")
        assertEquals(403, mvc.getWithCookies(cookies, "/admin/app-access").response.status)
        assertEquals(
            403,
            mvc.postJson(cookies, "/admin/app-access", csrf = true, json = grantJson("alice", "schema-docs", "viewer"))
                .response.status,
        )
        assertEquals(
            403,
            mvc.deleteWithCookies(cookies, "/admin/app-access/" + UUID.randomUUID(), csrf = true)
                .response.status,
        )
    }

    @Test
    fun adminGrantListRevokeFlow() {
        val admin = signedIn("alice")
        access.put(userId("alice"), "alice", ADMIN_APP, "admin")
        signedIn("bob")
        val granted = mvc.postJson(
            admin,
            "/admin/app-access",
            csrf = true,
            json = grantJson("bob", "schema-docs", "viewer"),
        )
        granted.expectStatus(200)
        assertTrue(granted.bodyText().contains(""""username":"bob""""))
        val id = mapper.readTree(granted.bodyText())["id"].asText()
        val list = mvc.getWithCookies(admin, "/admin/app-access")
        list.expectStatus(200)
        assertTrue(list.bodyText().contains("schema-docs"))
        assertTrue(list.bodyText().contains("bob"))
        mvc.deleteWithCookies(admin, "/admin/app-access/$id", csrf = true).expectStatus(204)
        assertEquals(
            404,
            mvc.deleteWithCookies(admin, "/admin/app-access/$id", csrf = true).response.status,
        )
    }

    @Test
    fun adminGrantValidation() {
        val admin = signedIn("alice")
        access.put(userId("alice"), "alice", ADMIN_APP, "admin")
        assertEquals(
            404,
            mvc.postJson(admin, "/admin/app-access", csrf = true, json = grantJson("carol", "schema-docs", "viewer"))
                .response.status,
        )
        assertEquals(
            400,
            mvc.postJson(admin, "/admin/app-access", csrf = true, json = grantJson("A!", "schema-docs", "viewer"))
                .response.status,
        )
        assertEquals(
            400,
            mvc.postJson(admin, "/admin/app-access", csrf = true, json = grantJson("alice", "../etc", "viewer"))
                .response.status,
        )
        assertEquals(
            400,
            mvc.postJson(admin, "/admin/app-access", csrf = true, json = grantJson("alice", "schema-docs", "bad role!"))
                .response.status,
        )
    }

    @Test
    fun grantWithoutCsrfIsForbidden() {
        val admin = signedIn("alice")
        access.put(userId("alice"), "alice", ADMIN_APP, "admin")
        val result = mvc.postJson(
            admin,
            "/admin/app-access",
            csrf = false,
            json = grantJson("alice", "schema-docs", "viewer"),
        )
        assertEquals(403, result.response.status)
    }

    @Test
    fun revokeWithoutCsrfIsForbidden() {
        val admin = signedIn("alice")
        access.put(userId("alice"), "alice", ADMIN_APP, "admin")
        val granted = mvc.postJson(
            admin,
            "/admin/app-access",
            csrf = true,
            json = grantJson("alice", "schema-docs", "viewer"),
        )
        granted.expectStatus(200)
        val id = mapper.readTree(granted.bodyText())["id"].asText()
        val result = mvc.deleteWithCookies(admin, "/admin/app-access/$id", csrf = false)
        assertEquals(403, result.response.status)
    }

    private fun userId(username: String) = accounts.findByUsername(username)!!.id

    private fun signedIn(username: String): TestCookies {
        val cookies = TestCookies()
        mvc.getWithCookies(cookies, "/csrf").expectStatus(200)
        val result = mvc.postJson(
            cookies,
            "/register",
            csrf = true,
            json = mapper.writeValueAsString(mapOf("username" to username, "password" to "twelvechars!!")),
        )
        result.expectStatus(201)
        return cookies
    }

    private fun grantJson(username: String, app: String, role: String): String =
        mapper.writeValueAsString(mapOf("username" to username, "app" to app, "role" to role))
}
