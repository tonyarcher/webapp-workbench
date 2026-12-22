package userapi.web
import com.fasterxml.jackson.databind.ObjectMapper
import userapi.domain.pkceS256
import userapi.http.TestCookies
import userapi.http.bodyText
import userapi.http.expectStatus
import userapi.http.getWithCookies
import userapi.http.location
import userapi.http.postForm
import userapi.http.postJson
import kotlin.test.Test
import kotlin.test.assertTrue

class OAuthRoutesTest : WebSliceTestBase() {

    private val redirect = REDIRECT
    private val verifier = "v".repeat(43)

    @Test
    fun authorizeTokenAndRejectReplay() {
        val cookies = TestCookies()
        mvc.getWithCookies(cookies, "/csrf").expectStatus(200)
        registerAlice(cookies)
        val code = authorize(cookies)
        val token = exchange(code)
        assertTrue(token.contains("access_token"))
        val replay = exchange(code)
        assertTrue(replay.contains("invalid_grant"))
    }

    private fun registerAlice(cookies: TestCookies) {
        val created = mvc.postJson(
            cookies,
            "/register",
            csrf = true,
            json = mapper.writeValueAsString(mapOf("username" to "alice", "password" to "twelvechars!!")),
        )
        created.expectStatus(201)
    }

    private fun authorize(cookies: TestCookies): String {
        val challenge = pkceS256(verifier)
        val result = mvc.getWithCookies(
            cookies,
            "/oauth/authorize?response_type=code&client_id=fitness&redirect_uri=$redirect" +
                "&code_challenge=$challenge&code_challenge_method=S256&state=xyz",
        )
        result.expectStatus(302)
        val loc = result.location()
        assertTrue(loc.contains("code="))
        return loc.substringAfter("code=").substringBefore("&")
    }

    private fun exchange(code: String): String {
        val cookies = TestCookies()
        val result = mvc.postForm(
            cookies,
            "/oauth/token",
            csrf = false,
            params = mapOf(
                "grant_type" to "authorization_code",
                "code" to code,
                "redirect_uri" to redirect,
                "client_id" to "fitness",
                "code_verifier" to verifier,
            ),
        )
        return result.bodyText()
    }

    companion object {
        private const val REDIRECT: String = "http://localhost/fitness/"
    }
}
