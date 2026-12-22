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

class AccountLockoutTest : WebSliceTestBase() {

    private fun json(username: String, password: String): String =
        mapper.writeValueAsString(mapOf("username" to username, "password" to password))

    @Test
    fun repeatedFailuresLockAccount() {
        val cookies = TestCookies()
        mvc.getWithCookies(cookies, "/csrf").expectStatus(200)
        mvc.postJson(cookies, "/register", csrf = true, json = json("dave", "twelvechars!!")).expectStatus(201)
        repeat(5) {
            val wrong = mvc.postJson(cookies, "/login", csrf = true, json = json("dave", "wrongpassword1"))
            assertEquals(HttpStatus.UNAUTHORIZED.value(), wrong.response.status)
        }
        val locked = mvc.postJson(cookies, "/login", csrf = true, json = json("dave", "twelvechars!!"))
        assertEquals(HttpStatus.UNAUTHORIZED.value(), locked.response.status)
        assertTrue(locked.bodyText().contains("invalid credentials"))
    }

    @Test
    fun unknownUserNeverLocks() {
        val cookies = TestCookies()
        mvc.getWithCookies(cookies, "/csrf").expectStatus(200)
        repeat(3) {
            val res = mvc.postJson(cookies, "/login", csrf = true, json = json("nobody", "twelvechars!!"))
            assertEquals(HttpStatus.UNAUTHORIZED.value(), res.response.status)
        }
    }
}
