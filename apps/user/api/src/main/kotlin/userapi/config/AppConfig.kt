package userapi.config

import com.fasterxml.jackson.databind.ObjectMapper
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import userapi.Settings
import userapi.accounts.AccountServices
import userapi.accounts.AccountStore
import userapi.accounts.AppAccessStore
import userapi.accounts.FediverseClient
import userapi.accounts.FediverseService
import userapi.accounts.FediverseStore
import userapi.accounts.JdkFediverseClient
import userapi.accounts.JpaAccountStore
import userapi.accounts.JpaAppAccessStore
import userapi.accounts.JpaChallengeStore
import userapi.accounts.JpaFediverseStore
import userapi.accounts.JpaOAuthStore
import userapi.accounts.JpaPasskeyStore
import userapi.accounts.JpaProfileMetaStore
import userapi.accounts.JpaTotpStore
import userapi.accounts.OAuthService
import userapi.accounts.OAuthStore
import userapi.accounts.PasskeyService
import userapi.accounts.PasskeyStore
import userapi.accounts.ProfileMetaStore
import userapi.accounts.TotpStore
import userapi.accounts.WebauthnChallengeStore
import userapi.accounts.buildRelyingParty
import userapi.crypto.Argon2Hasher
import userapi.crypto.JwtSigner
import userapi.crypto.Rfc6238Totp
import userapi.db.dataSource
import userapi.db.ensureDatabase
import userapi.http.RateLimitCounter
import userapi.http.RateLimiter
import userapi.persist.AppAccessRepo
import userapi.persist.AuthCodeRepo
import userapi.persist.BackupCodeRepo
import userapi.persist.FediverseIdentityRepo
import userapi.persist.FediversePendingRepo
import userapi.persist.JpaRateLimitStore
import userapi.persist.LoginChallengeRepo
import userapi.persist.OAuthClientRepo
import userapi.persist.PasskeyRepo
import userapi.persist.RateLimitRepo
import userapi.persist.RedirectUriRepo
import userapi.persist.RefreshTokenRepo
import userapi.persist.SessionRepo
import userapi.persist.SigningKeyRepo
import userapi.persist.UserProfileMetaRepo
import userapi.persist.UserRepo
import userapi.persist.WebauthnChallengeRepo
import userapi.settingsFromEnv
import java.net.InetAddress
import java.net.http.HttpClient
import java.net.http.HttpResponse
import java.time.Clock
import java.time.Duration
import javax.sql.DataSource

@Configuration
class AppConfig {
    @Bean
    fun settings(): Settings = settingsFromEnv(System.getenv())

    /** Testable overload: the bean reads the process environment, which tests
     *  cannot set, so this lets them pass an explicit map. */
    internal fun settingsFor(env: Map<String, String>): Settings = settingsFromEnv(env)

    @Bean
    fun clock(): Clock = Clock.systemUTC()

    @Bean
    fun dataSource(): DataSource = dataSourceFromEnv(System.getenv())

    internal fun dataSourceFromEnv(env: Map<String, String>): DataSource {
        val url = env["DATABASE_URL"].orEmpty()
        require(url.isNotBlank()) { "DATABASE_URL required" }
        ensureDatabase(url)
        return dataSource(url)
    }

    @Bean
    fun jwtSigner(oauthStore: OAuthStore, settings: Settings): JwtSigner = JwtSigner(oauthStore, settings.issuer)
}

@Configuration
class StoreConfig {
    @Bean
    fun accountStore(userRepo: UserRepo, sessionRepo: SessionRepo): AccountStore =
        JpaAccountStore(userRepo, sessionRepo)

    @Bean
    fun appAccessStore(appAccessRepo: AppAccessRepo, userRepo: UserRepo): AppAccessStore =
        JpaAppAccessStore(appAccessRepo, userRepo)

    @Bean
    fun totpStore(userRepo: UserRepo, challengeRepo: LoginChallengeRepo, backupRepo: BackupCodeRepo): TotpStore =
        JpaTotpStore(userRepo, challengeRepo, backupRepo)

    @Bean
    fun passkeyStore(passkeyRepo: PasskeyRepo, userRepo: UserRepo): PasskeyStore =
        JpaPasskeyStore(passkeyRepo, userRepo)

    @Bean
    fun challengeStore(challengeRepo: WebauthnChallengeRepo): WebauthnChallengeStore = JpaChallengeStore(challengeRepo)

    @Bean
    fun rateLimitCounter(rateLimitRepo: RateLimitRepo): RateLimitCounter = JpaRateLimitStore(rateLimitRepo)

    @Bean
    fun oauthStore(
        clientRepo: OAuthClientRepo,
        redirectRepo: RedirectUriRepo,
        keyRepo: SigningKeyRepo,
        codeRepo: AuthCodeRepo,
        refreshRepo: RefreshTokenRepo,
    ): OAuthStore = JpaOAuthStore(clientRepo, redirectRepo, keyRepo, codeRepo, refreshRepo)

    @Bean
    fun passkeyService(
        passkeyStore: PasskeyStore,
        challengeStore: WebauthnChallengeStore,
        settings: Settings,
        clock: Clock,
    ): PasskeyService = PasskeyService(buildRelyingParty(settings, passkeyStore), passkeyStore, challengeStore, clock)

    @Bean
    fun oauthService(oauthStore: OAuthStore, signer: JwtSigner, clock: Clock): OAuthService =
        OAuthService(oauthStore, signer, clock)

    @Bean
    fun accountServices(
        accountStore: AccountStore,
        appAccessStore: AppAccessStore,
        totpStore: TotpStore,
        passkeyService: PasskeyService,
        oauthService: OAuthService,
        rateLimitCounter: RateLimitCounter,
        clock: Clock,
        fediverse: FediverseService,
        profileMetaStore: ProfileMetaStore,
        jwtSigner: JwtSigner,
    ): AccountServices = AccountServices(
        store = accountStore,
        hasher = Argon2Hasher(),
        limiter = RateLimiter(rateLimitCounter),
        clock = clock,
        totpStore = totpStore,
        totp = Rfc6238Totp(),
        passkeys = passkeyService,
        oauth = oauthService,
        fediverse = fediverse,
        appAccess = appAccessStore,
        profileMeta = profileMetaStore,
        jwtSigner = jwtSigner,
    )
}

@Configuration
class StoreConfigFediverse {
    @Bean
    fun fediverseClient(mapper: ObjectMapper): FediverseClient {
        // One shared client: 5 s connect, 10 s read, never follow redirects.
        // `fetch` closes over it so every request inherits those limits.
        val http = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(CONNECT_TIMEOUT_SEC))
            .followRedirects(HttpClient.Redirect.NEVER)
            .build()
        return JdkFediverseClient(
            mapper = mapper,
            readTimeout = Duration.ofSeconds(READ_TIMEOUT_SEC),
            fetch = { request -> http.send(request, HttpResponse.BodyHandlers.ofInputStream()) },
            resolveAddresses = { host -> InetAddress.getAllByName(host) },
        )
    }

    @Bean
    fun fediverseStore(
        fediversePendingRepo: FediversePendingRepo,
        fediverseIdentityRepo: FediverseIdentityRepo,
    ): FediverseStore = JpaFediverseStore(fediversePendingRepo, fediverseIdentityRepo)

    @Bean
    fun fediverseService(
        fediverseClient: FediverseClient,
        fediverseStore: FediverseStore,
        accountStore: AccountStore,
        totpStore: TotpStore,
        clock: Clock,
        settings: Settings,
    ): FediverseService = FediverseService(
        client = fediverseClient,
        fediverseStore = fediverseStore,
        accountStore = accountStore,
        hasher = Argon2Hasher(),
        totpStore = totpStore,
        clock = clock,
        publicBase = settings.publicBase,
    )

    private companion object {
        const val CONNECT_TIMEOUT_SEC: Long = 5
        const val READ_TIMEOUT_SEC: Long = 10
    }
}

/** Profile-meta store bean, split out so StoreConfig stays under the
 *  TooManyFunctions ceiling. */
@Configuration
class StoreConfigProfileMeta {
    @Bean
    fun profileMetaStore(repo: UserProfileMetaRepo): ProfileMetaStore = JpaProfileMetaStore(repo)
}
