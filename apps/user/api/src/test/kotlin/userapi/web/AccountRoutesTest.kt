package userapi.web
import com.fasterxml.jackson.databind.ObjectMapper
import org.springframework.http.HttpStatus
import userapi.http.TestCookies
import userapi.http.bodyText
import userapi.http.csrfToken
import userapi.http.expectStatus
import userapi.http.getWithCookies
import userapi.http.postJson
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class AccountRoutesTest : WebSliceTestBase() {

    @Test
    fun registerLoginMeLogout() {
        val cookies = TestCookies()
        fetchCsrf(cookies)
        registerAlice(cookies)
        assertMeContainsAlice(cookies)
        logoutAndAssertUnauthorized(cookies)
        loginAlice(cookies)
        assertMeOk(cookies)
    }

    @Test
    fun csrfRequiredAndBadPassword() {
        val cookies = TestCookies()
        fetchCsrf(cookies)
        registerAlice(cookies)
        val missing = mvc.postJson(cookies, "/login", csrf = false, json = loginJson())
        assertEquals(HttpStatus.FORBIDDEN.value(), missing.response.status)
        val wrong = mvc.postJson(
            cookies,
            "/login",
            csrf = true,
            json = mapper.writeValueAsString(mapOf("username" to "alice", "password" to "wrong-password-long")),
        )
        assertEquals(HttpStatus.UNAUTHORIZED.value(), wrong.response.status)
        assertTrue(wrong.bodyText().contains("invalid credentials"))
    }

    @Test
    fun duplicateUsernameConflict() {
        val cookies = TestCookies()
        fetchCsrf(cookies)
        registerAlice(cookies)
        val dup = mvc.postJson(cookies, "/register", csrf = true, json = registerJson("otherpassword1"))
        assertEquals(HttpStatus.CONFLICT.value(), dup.response.status)
    }

    @Test
    fun metaDefaultsEmptyThenPersists() {
        val cookies = TestCookies()
        fetchCsrf(cookies)
        registerAlice(cookies)
        val fresh = mvc.getWithCookies(cookies, "/me")
        assertTrue(fresh.bodyText().contains("appsPinned"))
        val saved = postMeta(cookies, """{"appsFilter":" ball ","appsPinned":["baseball"]}""")
        assertEquals(200, saved.response.status)
        assertEquals("ball", mapper.readTree(saved.bodyText())["appsFilter"].asText())
        assertTrue(saved.bodyText().contains("baseball"))
        val me = mvc.getWithCookies(cookies, "/me")
        assertEquals("ball", mapper.readTree(me.bodyText())["meta"]["appsFilter"].asText())
        // A partial update leaves the other field alone.
        val pinnedOnly = postMeta(cookies, """{"appsPinned":["fitness"]}""")
        assertEquals(200, pinnedOnly.response.status)
        assertEquals("ball", mapper.readTree(pinnedOnly.bodyText())["appsFilter"].asText())
        assertTrue(pinnedOnly.bodyText().contains("fitness"))
        // An empty update changes nothing; an empty list clears the pins.
        val empty = postMeta(cookies, "{}")
        assertEquals(200, empty.response.status)
        assertEquals("ball", mapper.readTree(empty.bodyText())["appsFilter"].asText())
        val cleared = postMeta(cookies, """{"appsFilter":"","appsPinned":[]}""")
        assertEquals(200, cleared.response.status)
        assertEquals("", mapper.readTree(cleared.bodyText())["appsFilter"].asText())
        assertTrue(mapper.readTree(cleared.bodyText())["appsPinned"].isEmpty)
    }

    private fun postMeta(cookies: TestCookies, json: String) =
        mvc.postJson(cookies, "/me/meta", csrf = true, json = json)

    @Test
    fun metaRejectsBadValuesAndMissingCsrf() {
        val cookies = TestCookies()
        fetchCsrf(cookies)
        registerAlice(cookies)
        val bad = mvc.postJson(
            cookies,
            "/me/meta",
            csrf = true,
            json = mapper.writeValueAsString(mapOf("appsPinned" to listOf("Bad Id"))),
        )
        assertEquals(HttpStatus.BAD_REQUEST.value(), bad.response.status)
        val longFilter = postMeta(cookies, mapper.writeValueAsString(mapOf("appsFilter" to "x".repeat(101))))
        assertEquals(HttpStatus.BAD_REQUEST.value(), longFilter.response.status)
        val noCsrf = mvc.postJson(cookies, "/me/meta", csrf = false, json = """{"appsFilter":"x"}""")
        assertEquals(HttpStatus.FORBIDDEN.value(), noCsrf.response.status)
    }

    private fun fetchCsrf(cookies: TestCookies): String {
        val result = mvc.getWithCookies(cookies, "/csrf")
        result.expectStatus(200)
        return result.csrfToken(mapper)
    }

    private fun registerAlice(cookies: TestCookies) {
        val created = mvc.postJson(cookies, "/register", csrf = true, json = registerJson())
        assertEquals(201, created.response.status)
    }

    private fun registerJson(password: String = "twelvechars!!"): String =
        mapper.writeValueAsString(mapOf("username" to "alice", "password" to password))

    private fun loginJson(): String = registerJson()

    private fun assertMeContainsAlice(cookies: TestCookies) {
        val me = mvc.getWithCookies(cookies, "/me")
        assertEquals(200, me.response.status)
        assertTrue(me.bodyText().contains("alice"))
    }

    private fun logoutAndAssertUnauthorized(cookies: TestCookies) {
        val loggedOut = mvc.postJson(cookies, "/logout", csrf = true, json = null)
        assertEquals(200, loggedOut.response.status)
        assertEquals(HttpStatus.UNAUTHORIZED.value(), mvc.getWithCookies(cookies, "/me").response.status)
    }

    private fun loginAlice(cookies: TestCookies) {
        val login = mvc.postJson(cookies, "/login", csrf = true, json = loginJson())
        assertEquals(200, login.response.status)
    }

    private fun assertMeOk(cookies: TestCookies) {
        assertEquals(200, mvc.getWithCookies(cookies, "/me").response.status)
    }
}
