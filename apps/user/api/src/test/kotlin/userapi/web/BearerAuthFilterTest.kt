package userapi.web

import com.fasterxml.jackson.databind.ObjectMapper
import org.mockito.kotlin.any
import org.mockito.kotlin.eq
import org.mockito.kotlin.mock
import org.mockito.kotlin.whenever
import org.springframework.mock.web.MockFilterChain
import org.springframework.mock.web.MockHttpServletRequest
import org.springframework.mock.web.MockHttpServletResponse
import userapi.accounts.AccountServices
import userapi.accounts.StoredSession
import userapi.crypto.AccessClaims
import userapi.crypto.JwtSigner
import userapi.http.FakeAccountStore
import userapi.http.PlainHasher
import java.time.Clock
import java.time.Instant
import java.time.ZoneOffset
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull

class BearerAuthFilterTest {
    private val now: Instant = Instant.parse("2026-12-11T12:00:00Z")
    private val clock: Clock = Clock.fixed(now, ZoneOffset.UTC)

    private fun servicesWithBearer(): Pair<AccountServices, java.util.UUID> {
        val store = FakeAccountStore()
        val userId = checkNotNull(store.createUser("alice", "plain:whatever-password"))
        val signer: JwtSigner = mock()
        whenever(signer.verifyAccessToken(eq("good-token"), any())).thenReturn(
            AccessClaims(userId.toString(), "alice", "times-up", now.plusSeconds(600)),
        )
        whenever(signer.verifyAccessToken(eq("bad-token"), any())).thenReturn(null)
        val services = AccountServices(
            store = store,
            hasher = PlainHasher(),
            limiter = testLimiter(limit = 100),
            clock = clock,
            jwtSigner = signer,
        )
        return services to userId
    }

    @Test
    fun validBearerGrantsSession() {
        val (services, userId) = servicesWithBearer()
        val request = MockHttpServletRequest().apply {
            addHeader("Authorization", "Bearer good-token")
        }
        SessionAuthFilter(services).doFilter(request, MockHttpServletResponse(), MockFilterChain())
        val session = request.getAttribute(SESSION_ATTR) as? StoredSession
        assertNotNull(session)
        assertEquals(userId, session.userId)
        assertEquals("alice", session.username)
    }

    @Test
    fun invalidBearerStaysUnauthenticated() {
        val (services, _) = servicesWithBearer()
        val request = MockHttpServletRequest().apply {
            addHeader("Authorization", "Bearer bad-token")
        }
        SessionAuthFilter(services).doFilter(request, MockHttpServletResponse(), MockFilterChain())
        assertNull(request.getAttribute(SESSION_ATTR))
    }

    @Test
    fun validTokenForDeletedUserStaysUnauthenticated() {
        val (services, _) = servicesWithBearer()
        val ghostSigner: JwtSigner = mock()
        whenever(ghostSigner.verifyAccessToken(eq("ghost-token"), any())).thenReturn(
            AccessClaims(java.util.UUID.randomUUID().toString(), "ghost", "times-up", now.plusSeconds(600)),
        )
        val ghostServices = services.copy(jwtSigner = ghostSigner)
        val request = MockHttpServletRequest().apply {
            addHeader("Authorization", "Bearer ghost-token")
        }
        SessionAuthFilter(ghostServices).doFilter(request, MockHttpServletResponse(), MockFilterChain())
        assertNull(request.getAttribute(SESSION_ATTR))
    }

    @Test
    fun csrfSkipsBearerRequests() {
        val request = MockHttpServletRequest().apply {
            method = "POST"
            requestURI = "/me/meta"
            addHeader("Authorization", "Bearer good-token")
        }
        val response = MockHttpServletResponse()
        CsrfFilter(ObjectMapper()).doFilter(request, response, MockFilterChain())
        assertEquals(200, response.status)
    }
}
