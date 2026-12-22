package userapi.web

import com.fasterxml.jackson.databind.ObjectMapper
import org.junit.jupiter.api.BeforeEach
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import org.springframework.context.annotation.Import
import org.springframework.test.context.TestPropertySource
import org.springframework.test.context.bean.override.mockito.MockitoBean
import org.springframework.test.web.servlet.MockMvc
import userapi.Settings
import userapi.accounts.AccountServices
import userapi.accounts.McpClientService
import userapi.accounts.OAuthService
import userapi.accounts.PasskeyService
import userapi.accounts.buildRelyingParty
import userapi.crypto.JwtSigner
import userapi.domain.OAuthClient
import userapi.http.AcceptingTotp
import userapi.http.FakeAccountStore
import userapi.http.FakeAppAccessStore
import userapi.http.FakeChallengeStore
import userapi.http.FakeOAuthStore
import userapi.http.FakePasskeyStore
import userapi.http.FakeProfileMetaStore
import userapi.http.FakeTotpStore
import userapi.http.PlainHasher
import userapi.settingsForTest
import java.time.Clock
import java.time.Instant
import java.time.ZoneOffset
import javax.sql.DataSource

/**
 * One Spring context for every web slice test in this module that accepts the
 * full test fixture.
 *
 * Spring caches a context per unique configuration. Subclasses must not add
 * `@Import`, `@MockitoBean`, `@TestPropertySource` or a nested `@Configuration`
 * of their own, or the cache key changes and each class boots its own context
 * again, which is the dominant test cost here.
 *
 * The fixture is a superset: every controller, a real `AccountServices` wired
 * to in-memory fakes for each collaborator, and a mocked `DataSource`. The
 * fakes are reset before every test method, so classes sharing the context do
 * not leak accounts, sessions or challenges into one another.
 */
@WebMvcTest
@Import(
    SecurityConfig::class,
    RequestIdFilter::class,
    ErrorAdvice::class,
    AccountController::class,
    ApiRootController::class,
    AppAccessController::class,
    FediverseController::class,
    HealthController::class,
    McpController::class,
    OAuthController::class,
    OidcController::class,
    PasskeyController::class,
    ProfileMetaController::class,
    TotpController::class,
    WebSliceTestBase.TestBeans::class,
)
@TestPropertySource(properties = ["CORS_ALLOWED_ORIGINS=https://cdn.example.com, https://app.example.com"])
abstract class WebSliceTestBase {
    @Autowired
    lateinit var mvc: MockMvc

    @Autowired
    lateinit var mapper: ObjectMapper

    @Autowired
    lateinit var accountServices: AccountServices

    @Autowired
    lateinit var accountStore: FakeAccountStore

    @Autowired
    lateinit var appAccessStore: FakeAppAccessStore

    @Autowired
    lateinit var oauthStore: FakeOAuthStore

    @Autowired
    lateinit var totpStore: FakeTotpStore

    @Autowired
    lateinit var passkeyStore: FakePasskeyStore

    @Autowired
    lateinit var challengeStore: FakeChallengeStore

    @Autowired
    lateinit var profileMetaStore: FakeProfileMetaStore

    @Autowired
    lateinit var clock: Clock

    @MockitoBean
    lateinit var dataSource: DataSource

    @MockitoBean
    lateinit var mcpClients: McpClientService

    @BeforeEach
    fun resetFakes() {
        accountStore.reset()
        appAccessStore.reset()
        oauthStore.reset()
        totpStore.reset()
        passkeyStore.reset()
        challengeStore.reset()
        profileMetaStore.reset()
    }

    @Configuration
    class TestBeans {
        @Bean
        fun settings(): Settings = settingsForTest(cookieSecure = false)

        @Bean
        fun clock(): Clock = Clock.fixed(Instant.parse("2026-09-11T17:00:00Z"), ZoneOffset.UTC)

        @Bean
        fun accountStore(): FakeAccountStore = FakeAccountStore()

        @Bean
        fun appAccessStore(accountStore: FakeAccountStore): FakeAppAccessStore =
            FakeAppAccessStore { name -> accountStore.findByUsername(name)?.id }

        @Bean
        fun oauthStore(): FakeOAuthStore = FakeOAuthStore().apply {
            putClient(OAuthClient("fitness", setOf("http://localhost/fitness/")))
        }

        @Bean
        fun totpStore(): FakeTotpStore = FakeTotpStore()

        @Bean
        fun passkeyStore(): FakePasskeyStore = FakePasskeyStore()

        @Bean
        fun challengeStore(): FakeChallengeStore = FakeChallengeStore()

        @Bean
        fun profileMetaStore(): FakeProfileMetaStore = FakeProfileMetaStore()

        @Bean
        fun accountServices(
            clock: Clock,
            settings: Settings,
            accountStore: FakeAccountStore,
            appAccessStore: FakeAppAccessStore,
            oauthStore: FakeOAuthStore,
            totpStore: FakeTotpStore,
            passkeyStore: FakePasskeyStore,
            challengeStore: FakeChallengeStore,
            profileMetaStore: FakeProfileMetaStore,
        ): AccountServices {
            val passkeys =
                PasskeyService(buildRelyingParty(settings, passkeyStore), passkeyStore, challengeStore, clock)
            val oauth = OAuthService(oauthStore, JwtSigner(oauthStore, settings.issuer), clock)
            return AccountServices(
                store = accountStore,
                hasher = PlainHasher(),
                limiter = testLimiter(limit = 100),
                clock = clock,
                totpStore = totpStore,
                totp = AcceptingTotp(),
                passkeys = passkeys,
                oauth = oauth,
                appAccess = appAccessStore,
                profileMeta = profileMetaStore,
            )
        }
    }
}
