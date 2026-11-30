package userapi.web

import org.mockito.kotlin.mock
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import org.springframework.context.annotation.Import
import org.springframework.http.HttpStatus
import org.springframework.http.MediaType
import org.springframework.test.annotation.DirtiesContext
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post
import userapi.Settings
import userapi.accounts.AccountServices
import userapi.accounts.FediverseAccount
import userapi.accounts.FediverseApp
import userapi.accounts.FediverseClient
import userapi.accounts.FediversePending
import userapi.accounts.FediverseService
import userapi.accounts.FediverseStore
import userapi.accounts.TotpStore
import userapi.domain.sha256Hex
import userapi.http.FakeAccountStore
import userapi.http.PlainHasher
import userapi.http.TestCookies
import userapi.http.expectStatus
import userapi.http.getWithCookies
import userapi.http.location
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

@WebMvcTest(FediverseController::class)
@Import(SecurityConfig::class, RequestIdFilter::class, FediverseController::class, ErrorAdvice::class)
@DirtiesContext(classMode = DirtiesContext.ClassMode.AFTER_EACH_TEST_METHOD)
class FediverseRoutesTest {
    @Autowired
    private lateinit var mvc: MockMvc

    @Autowired
    private lateinit var fediverseStore: MemFediverseStore

    @Autowired
    private lateinit var accountStore: FakeAccountStore

    class NoopFediverseClient : FediverseClient {
        override fun registerApp(
            host: String,
            redirectUri: String,
            clientName: String,
            website: String?,
        ): FediverseApp = FediverseApp("app-id", "app-secret")

        override fun exchangeCode(host: String, app: FediverseApp, redirectUri: String, code: String): String =
            "remote-token"

        override fun verifyCredentials(host: String, accessToken: String): FediverseAccount =
            FediverseAccount(id = "remote-1", username = "alice", acct = "alice")
    }

    class MemFediverseStore : FediverseStore {
        val pending = mutableMapOf<String, FediversePending>()
        val identities = mutableMapOf<Pair<String, String>, UUID>()
        val expiry = mutableMapOf<String, Instant>()
        override fun createPending(
            stateHash: String,
            host: String,
            clientId: String,
            clientSecret: String,
            returnPath: String?,
            expiresAt: Instant,
        ) {
            pending[stateHash] = FediversePending(host, clientId, clientSecret, returnPath)
            expiry[stateHash] = expiresAt
        }
        override fun takePending(stateHash: String, now: Instant): FediversePending? {
            // Mirror the JPA store: one unexpired row is taken atomically; expired rows are gone.
            val expires = expiry[stateHash] ?: return null
            expiry.remove(stateHash)
            if (!expires.isAfter(now)) {
                pending.remove(stateHash)
                return null
            }
            return pending.remove(stateHash)
        }
        override fun deleteExpiredPending(now: Instant) = Unit
        override fun findIdentity(host: String, remoteAccountId: String): UUID? = identities[host to remoteAccountId]
        override fun linkIdentity(userId: UUID, host: String, remoteAccountId: String, acct: String): Boolean {
            val key = host to remoteAccountId
            if (key in identities) return false
            identities[key] = userId
            return true
        }
    }

    class MemTotpStore : TotpStore {
        val challenges = mutableMapOf<String, UUID>()
        override fun setPendingSecret(userId: UUID, secret: String) = Unit
        override fun pendingSecret(userId: UUID): String? = null
        override fun enableSecret(userId: UUID, secret: String) = Unit
        override fun enabledSecret(userId: UUID): String? = null
        override fun replaceBackupHashes(userId: UUID, hashes: List<String>) = Unit
        override fun consumeBackupHash(userId: UUID, codeHash: String): Boolean = false
        override fun insertChallenge(userId: UUID, tokenHash: String, expiresAt: Instant) {
            challenges[tokenHash] = userId
        }
        override fun findChallenge(tokenHash: String, now: Instant): UUID? = challenges[tokenHash]
        override fun deleteChallenge(tokenHash: String) {
            challenges.remove(tokenHash)
        }
    }

    @Configuration
    class TestBeans {
        @Bean fun settings(): Settings = settingsForTest(cookieSecure = false)

        @Bean fun clock(): Clock = Clock.fixed(Instant.parse("2026-09-11T17:00:00Z"), ZoneOffset.UTC)

        @Bean fun dataSource(): DataSource = mock()

        @Bean fun fediverseStore(): MemFediverseStore = MemFediverseStore()

        @Bean fun accountStore(): FakeAccountStore = FakeAccountStore()

        @Bean fun fediverseClient(): FediverseClient = NoopFediverseClient()

        @Bean
        fun services(
            clock: Clock,
            settings: Settings,
            fediverseStore: MemFediverseStore,
            accountStore: FakeAccountStore,
            fediverseClient: FediverseClient,
        ): AccountServices {
            val hasher = PlainHasher()
            val totpStore = MemTotpStore()
            return AccountServices(
                store = accountStore,
                hasher = hasher,
                limiter = testLimiter(limit = 100),
                clock = clock,
                totpStore = totpStore,
                fediverse = FediverseService(
                    fediverseClient,
                    fediverseStore,
                    accountStore,
                    hasher,
                    totpStore,
                    clock,
                    settings.publicBase,
                ),
            )
        }
    }

    @Autowired
    private lateinit var clock: Clock

    private fun csrf(): TestCookies = TestCookies().also { it.put(CSRF_COOKIE, "test-csrf") }

    /** Seed a pending row the way the service would: state hash plus a live expiry. */
    private fun seedPending(state: String, pending: FediversePending, expired: Boolean = false) {
        fediverseStore.pending[sha256Hex(state)] = pending
        val at = clock.instant()
        fediverseStore.expiry[sha256Hex(state)] =
            if (expired) at.minusSeconds(1) else at.plusSeconds(600)
    }

    @Test
    fun configReportsEnabled() {
        val result = mvc.getWithCookies(TestCookies(), "/external/fediverse/config")
        result.expectStatus(HttpStatus.OK.value())
        assertTrue(result.response.contentAsString.contains("\"enabled\":true"), result.response.contentAsString)
    }

    @Test
    fun startRequiresCsrf() {
        mvc.postJson(csrf(), "/external/fediverse/start", csrf = false, json = """{"host":"mastodon.social"}""")
            .expectStatus(HttpStatus.FORBIDDEN.value())
    }

    @Test
    fun startRequiresApiVersion() {
        val cookies = csrf()
        val builder = cookies.apply(post("/external/fediverse/start"))
            .header(CSRF_HEADER, cookies.csrf())
            .contentType(MediaType.APPLICATION_JSON)
            .content("""{"host":"mastodon.social"}""")
        mvc.perform(builder).andReturn().expectStatus(HttpStatus.NOT_FOUND.value())
    }

    @Test
    fun startRejectsBadHost() {
        val cookies = csrf()
        for (host in listOf("http://localhost", "127.0.0.1", "", "mastodon.social:8443", "localhost", "not a host")) {
            mvc.postJson(cookies, "/external/fediverse/start", csrf = true, json = """{"host":"$host"}""")
                .expectStatus(HttpStatus.BAD_REQUEST.value())
        }
    }

    @Test
    fun startRejectsMissingHost() {
        // `FediverseStartBody.host` defaults to "": normalizing fails, fixed code, no echo.
        val result = mvc.postJson(csrf(), "/external/fediverse/start", csrf = true, json = """{}""")
        result.expectStatus(HttpStatus.BAD_REQUEST.value())
        assertTrue(result.response.contentAsString.contains("\"host\""), result.response.contentAsString)
    }

    @Test
    fun startReturnsAuthorizeUrl() {
        val result = mvc.postJson(
            csrf(),
            "/external/fediverse/start",
            csrf = true,
            json = """{"host":"mastodon.social","return":"/times-up/"}""",
        )
        result.expectStatus(HttpStatus.OK.value())
        val body = result.response.contentAsString
        assertTrue(body.contains("authorizeUrl"), body)
        assertTrue(body.contains("https://mastodon.social/oauth/authorize"), body)
    }

    @Test
    fun callbackDeniedRedirectsToApp() {
        val result = mvc.perform(get("/external/fediverse/callback").param("error", "access_denied")).andReturn()
        result.expectStatus(HttpStatus.FOUND.value())
        assertEquals("/auth/?fediverse_error=denied", result.location())
    }

    @Test
    fun callbackUnknownStateRedirects() {
        mvc.perform(get("/external/fediverse/callback").param("state", "nope").param("code", "c")).andReturn()
            .expectStatus(HttpStatus.FOUND.value())
            .also { assertEquals("/auth/?fediverse_error=state", it.location()) }
    }

    @Test
    fun callbackMissingCodeRedirects() {
        mvc.perform(get("/external/fediverse/callback").param("state", "nope")).andReturn()
            .expectStatus(HttpStatus.FOUND.value())
            .also { assertEquals("/auth/?fediverse_error=state", it.location()) }
    }

    @Test
    fun callbackSuccessIssuesSessionAndSafeReturn() {
        seedPending("state", FediversePending("mastodon.social", "app-id", "app-secret", "/times-up/"))
        val cookies = TestCookies()
        val result = mvc.perform(
            cookies.apply(get("/external/fediverse/callback").param("state", "state").param("code", "c")),
        ).andReturn()
        result.expectStatus(HttpStatus.FOUND.value())
        assertEquals("/times-up/", result.location())
        val setCookie = result.response.getHeaders("Set-Cookie").joinToString(";")
        assertTrue(setCookie.contains("$SESSION_COOKIE="), setCookie)
        assertTrue(!result.location().contains("remote-token"), result.location())
        assertTrue(!setCookie.contains("remote-token"), setCookie)
    }

    @Test
    fun callbackTotpChallengeRedirectsToApp() {
        // The linked local account has TOTP: no session yet, challenge cookie instead.
        val userId = accountStore.createUser("totpuser", "hash")!!
        accountStore.setTotpEnabled(userId, true)
        seedPending("state", FediversePending("mastodon.social", "app-id", "app-secret", "/times-up/"))
        fediverseStore.identities["mastodon.social" to "remote-1"] = userId
        val result = mvc.perform(
            get("/external/fediverse/callback").param("state", "state").param("code", "c"),
        ).andReturn()
        result.expectStatus(HttpStatus.FOUND.value())
        assertEquals("/auth/?fediverse_totp=1&return=%2Ftimes-up%2F", result.location())
        val setCookie = result.response.getHeaders("Set-Cookie").joinToString(";")
        assertTrue(setCookie.contains("$PENDING_COOKIE="), setCookie)
        assertTrue(!setCookie.contains("$SESSION_COOKIE="), setCookie)
    }

    @Test
    fun callbackTotpChallengeWithoutReturn() {
        val userId = accountStore.createUser("totpuser", "hash")!!
        accountStore.setTotpEnabled(userId, true)
        seedPending("state", FediversePending("mastodon.social", "app-id", "app-secret", null))
        fediverseStore.identities["mastodon.social" to "remote-1"] = userId
        val result = mvc.perform(
            get("/external/fediverse/callback").param("state", "state").param("code", "c"),
        ).andReturn()
        result.expectStatus(HttpStatus.FOUND.value())
        assertEquals("/auth/?fediverse_totp=1", result.location())
    }

    @Test
    fun callbackOpenRedirectFallsBackToApp() {
        seedPending("state", FediversePending("mastodon.social", "app-id", "app-secret", "https://evil.example"))
        val result = mvc.perform(
            get("/external/fediverse/callback").param("state", "state").param("code", "c"),
        ).andReturn()
        result.expectStatus(HttpStatus.FOUND.value())
        assertEquals("/auth/", result.location())
    }

    @Test
    fun callbackSuccessWithoutReturnLandsOnApp() {
        seedPending("state", FediversePending("mastodon.social", "app-id", "app-secret", null))
        val result = mvc.perform(
            get("/external/fediverse/callback").param("state", "state").param("code", "c"),
        ).andReturn()
        result.expectStatus(HttpStatus.FOUND.value())
        assertEquals("/auth/", result.location())
    }

    @Test
    fun callbackExpiredStateRedirects() {
        seedPending(
            "state",
            FediversePending("mastodon.social", "app-id", "app-secret", "/times-up/"),
            expired = true,
        )
        mvc.perform(get("/external/fediverse/callback").param("state", "state").param("code", "c")).andReturn()
            .expectStatus(HttpStatus.FOUND.value())
            .also { assertEquals("/auth/?fediverse_error=state", it.location()) }
    }

    @Test
    fun callbackUnsafeStateFromInstanceIsNotReflected() {
        val result = mvc.perform(
            get("/external/fediverse/callback").param("state", "x").param("code", "y").param("error", "access_denied"),
        ).andReturn()
        assertTrue(
            !result.location().contains("access_denied") || result.location() == "/auth/?fediverse_error=denied",
            result.location(),
        )
    }
}

@WebMvcTest(FediverseController::class)
@Import(SecurityConfig::class, RequestIdFilter::class, FediverseController::class, ErrorAdvice::class)
@DirtiesContext(classMode = DirtiesContext.ClassMode.AFTER_EACH_TEST_METHOD)
class FediverseDisabledRoutesTest {
    @Autowired
    private lateinit var mvc: MockMvc

    @Configuration
    class TestBeans {
        @Bean fun settings(): Settings = settingsForTest(cookieSecure = false)

        @Bean fun clock(): Clock = Clock.fixed(Instant.parse("2026-09-11T17:00:00Z"), ZoneOffset.UTC)

        @Bean fun dataSource(): DataSource = mock()

        // No fediverse service: the feature is unavailable even on an HTTPS-capable base.
        @Bean
        fun services(clock: Clock): AccountServices = AccountServices(
            store = FakeAccountStore(),
            hasher = PlainHasher(),
            limiter = testLimiter(limit = 100),
            clock = clock,
        )
    }

    private fun csrf(): TestCookies = TestCookies().also { it.put(CSRF_COOKIE, "test-csrf") }

    @Test
    fun configReportsDisabled() {
        val result = mvc.getWithCookies(TestCookies(), "/external/fediverse/config")
        result.expectStatus(HttpStatus.OK.value())
        assertTrue(result.response.contentAsString.contains("\"enabled\":false"), result.response.contentAsString)
    }

    @Test
    fun startIsNotFoundWhenDisabled() {
        mvc.postJson(csrf(), "/external/fediverse/start", csrf = true, json = """{"host":"mastodon.social"}""")
            .expectStatus(HttpStatus.NOT_FOUND.value())
    }

    @Test
    fun callbackRedirectsDisabledWhenUnavailable() {
        val result = mvc.perform(get("/external/fediverse/callback").param("state", "x").param("code", "y")).andReturn()
        result.expectStatus(HttpStatus.FOUND.value())
        assertEquals("/auth/?fediverse_error=disabled", result.location())
    }
}
