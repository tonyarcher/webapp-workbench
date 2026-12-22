package userapi.web
import com.fasterxml.jackson.databind.ObjectMapper
import org.springframework.http.HttpStatus
import userapi.http.TestCookies
import userapi.http.bodyText
import userapi.http.expectStatus
import userapi.http.getWithCookies
import userapi.http.postJson
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class PasskeyRoutesTest : WebSliceTestBase() {

    @Test
    fun registerBeginNeedsSessionAndReturnsOptions() {
        val cookies = TestCookies()
        mvc.getWithCookies(cookies, "/csrf").expectStatus(200)
        val anon = mvc.postJson(cookies, "/passkey/register/begin", csrf = true, json = null)
        assertEquals(HttpStatus.UNAUTHORIZED.value(), anon.response.status)
        mvc.postJson(
            cookies,
            "/register",
            csrf = true,
            json = mapper.writeValueAsString(mapOf("username" to "alice", "password" to "twelvechars!!")),
        ).expectStatus(201)
        val begin = mvc.postJson(cookies, "/passkey/register/begin", csrf = true, json = null)
        begin.expectStatus(200)
        assertTrue(begin.bodyText().contains("publicKey"))
        val loginBegin = mvc.postJson(cookies, "/passkey/login/begin", csrf = true, json = null)
        loginBegin.expectStatus(200)
        assertTrue(loginBegin.bodyText().contains("publicKey"))
    }

    @Test
    fun meCountsPasskeys() {
        val cookies = TestCookies()
        mvc.getWithCookies(cookies, "/csrf").expectStatus(200)
        mvc.postJson(
            cookies,
            "/register",
            csrf = true,
            json = mapper.writeValueAsString(mapOf("username" to "bob", "password" to "twelvechars!!")),
        ).expectStatus(201)
        val me = mvc.getWithCookies(cookies, "/me")
        me.expectStatus(200)
        assertTrue(me.bodyText().contains("passkeyCount"))
    }
}
