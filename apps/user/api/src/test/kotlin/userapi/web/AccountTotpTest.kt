package userapi.web
import com.fasterxml.jackson.databind.ObjectMapper
import org.springframework.http.HttpStatus
import userapi.http.TestCookies
import userapi.http.bodyText
import userapi.http.expectStatus
import userapi.http.getWithCookies
import userapi.http.postJson
import java.util.UUID
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class AccountTotpTest : WebSliceTestBase() {

    private fun json(username: String, password: String): String =
        mapper.writeValueAsString(mapOf("username" to username, "password" to password))

    private fun userIdOf(username: String): UUID = accountStore.findByUsername(username)?.id ?: error("missing user")

    @Test
    fun loginWithTotpEnabledChallenges() {
        val cookies = TestCookies()
        mvc.getWithCookies(cookies, "/csrf").expectStatus(200)
        mvc.postJson(cookies, "/register", csrf = true, json = json("erin", "twelvechars!!")).expectStatus(201)
        val uid = userIdOf("erin")
        totpStore.enableSecret(uid, "TESTSECRETBASE32")
        val login = mvc.postJson(cookies, "/login", csrf = true, json = json("erin", "twelvechars!!"))
        assertEquals(200, login.response.status)
        assertTrue(login.bodyText().contains("totpRequired"))
        val finish = mvc.postJson(
            cookies,
            "/login/totp",
            csrf = true,
            json = mapper.writeValueAsString(mapOf("code" to "123456")),
        )
        assertEquals(200, finish.response.status)
    }

    @Test
    fun loginTotpBadCodeLocksOut() {
        val cookies = TestCookies()
        mvc.getWithCookies(cookies, "/csrf").expectStatus(200)
        mvc.postJson(cookies, "/register", csrf = true, json = json("frank", "twelvechars!!")).expectStatus(201)
        val uid = userIdOf("frank")
        totpStore.enableSecret(uid, "TESTSECRETBASE32")
        mvc.postJson(cookies, "/login", csrf = true, json = json("frank", "twelvechars!!")).expectStatus(200)
        val bad = mvc.postJson(
            cookies,
            "/login/totp",
            csrf = true,
            json = mapper.writeValueAsString(mapOf("code" to "000000")),
        )
        assertEquals(HttpStatus.UNAUTHORIZED.value(), bad.response.status)
    }

    @Test
    fun loginTotpBogusChallenge() {
        val cookies = TestCookies()
        mvc.getWithCookies(cookies, "/csrf").expectStatus(200)
        mvc.postJson(cookies, "/register", csrf = true, json = json("gina", "twelvechars!!")).expectStatus(201)
        val res = mvc.postJson(
            cookies,
            "/login/totp",
            csrf = true,
            json = mapper.writeValueAsString(mapOf("code" to "123456")),
        )
        assertEquals(HttpStatus.UNAUTHORIZED.value(), res.response.status)
    }

    @Test
    fun loginTotpUnknownChallenge() {
        val cookies = TestCookies()
        mvc.getWithCookies(cookies, "/csrf").expectStatus(200)
        mvc.postJson(cookies, "/register", csrf = true, json = json("hank", "twelvechars!!")).expectStatus(201)
        val uid = userIdOf("hank")
        totpStore.enableSecret(uid, "TESTSECRETBASE32")
        mvc.postJson(cookies, "/login", csrf = true, json = json("hank", "twelvechars!!")).expectStatus(200)
        cookies.put(PENDING_COOKIE, "bogus-pending-token")
        val res = mvc.postJson(
            cookies,
            "/login/totp",
            csrf = true,
            json = mapper.writeValueAsString(mapOf("code" to "123456")),
        )
        assertEquals(HttpStatus.UNAUTHORIZED.value(), res.response.status)
    }

    @Test
    fun lockedUserCannotFinishTotp() {
        val cookies = TestCookies()
        mvc.getWithCookies(cookies, "/csrf").expectStatus(200)
        mvc.postJson(cookies, "/register", csrf = true, json = json("ivan", "twelvechars!!")).expectStatus(201)
        val uid = userIdOf("ivan")
        totpStore.enableSecret(uid, "TESTSECRETBASE32")
        mvc.postJson(cookies, "/login", csrf = true, json = json("ivan", "twelvechars!!")).expectStatus(200)
        repeat(5) {
            mvc.postJson(cookies, "/login", csrf = true, json = json("ivan", "wrongpassword1"))
        }
        val finish = mvc.postJson(
            cookies,
            "/login/totp",
            csrf = true,
            json = mapper.writeValueAsString(mapOf("code" to "123456")),
        )
        assertEquals(HttpStatus.UNAUTHORIZED.value(), finish.response.status)
    }
}
