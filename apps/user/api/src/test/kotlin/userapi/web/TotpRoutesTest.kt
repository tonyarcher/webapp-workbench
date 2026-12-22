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

class TotpRoutesTest : WebSliceTestBase() {

    @Test
    fun enrollThenLoginRequiresCode() {
        val cookies = TestCookies()
        mvc.getWithCookies(cookies, "/csrf").expectStatus(200)
        enrollAlice(cookies)
        passwordLoginNeedsTotp(cookies)
        finishTotp(cookies)
    }

    private fun enrollAlice(cookies: TestCookies) {
        postPassword(cookies, "/register", "alice", "twelvechars!!").expectStatus(201)
        mvc.postJson(cookies, "/totp/begin", csrf = true, json = null).expectStatus(200)
        val confirm = postCode(cookies, "/totp/confirm", "123456")
        confirm.expectStatus(200)
        assertTrue(confirm.bodyText().contains("backupCodes"))
        mvc.postJson(cookies, "/logout", csrf = true, json = null).expectStatus(200)
    }

    private fun passwordLoginNeedsTotp(cookies: TestCookies) {
        val login = postPassword(cookies, "/login", "alice", "twelvechars!!")
        login.expectStatus(200)
        assertTrue(login.bodyText().contains("totpRequired"))
        assertEquals(HttpStatus.UNAUTHORIZED.value(), mvc.getWithCookies(cookies, "/me").response.status)
    }

    private fun finishTotp(cookies: TestCookies) {
        postCode(cookies, "/login/totp", "123456").expectStatus(200)
        assertEquals(200, mvc.getWithCookies(cookies, "/me").response.status)
    }

    private fun postPassword(cookies: TestCookies, path: String, username: String, password: String) = mvc.postJson(
        cookies,
        path,
        csrf = true,
        json = mapper.writeValueAsString(mapOf("username" to username, "password" to password)),
    )

    private fun postCode(cookies: TestCookies, path: String, code: String) = mvc.postJson(
        cookies,
        path,
        csrf = true,
        json = mapper.writeValueAsString(mapOf("code" to code)),
    )
}
