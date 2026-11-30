package userapi.accounts

import userapi.domain.FEDIVERSE_ERR_DENIED
import userapi.domain.FEDIVERSE_ERR_HOST
import userapi.domain.FEDIVERSE_ERR_REMOTE
import userapi.domain.FEDIVERSE_ERR_STATE
import userapi.domain.FEDIVERSE_PENDING_MAX_AGE_SEC
import userapi.domain.PasswordHasher
import userapi.domain.sha256Hex
import userapi.http.FakeAccountStore
import userapi.http.PlainHasher
import java.time.Clock
import java.time.Instant
import java.time.ZoneOffset
import java.util.UUID
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class FediverseServiceTest {
    private val now = Instant.parse("2026-09-11T17:00:00Z")
    private val clock: Clock = Clock.fixed(now, ZoneOffset.UTC)
    private val hasher: PasswordHasher = PlainHasher()
    private val publicBase = "https://workbench.example/user-api"
    private val callback = "https://workbench.example/user-api/external/fediverse/callback"

    private class FakeFediverseClient : FediverseClient {
        val app = FediverseApp(clientId = "app-id", clientSecret = "app-secret")
        var account = FediverseAccount(id = "remote-1", username = "alice", acct = "alice")
        var appCalls = 0
        var verifiedToken: String? = null
        var registeredHost: String? = null
        var registeredRedirect: String? = null
        var registeredWebsite: String? = "unset"
        var throwOnExchange: FediverseException? = null

        override fun registerApp(
            host: String,
            redirectUri: String,
            clientName: String,
            website: String?,
        ): FediverseApp {
            appCalls++
            registeredHost = host
            registeredRedirect = redirectUri
            registeredWebsite = website
            return app
        }

        override fun exchangeCode(host: String, app: FediverseApp, redirectUri: String, code: String): String {
            throwOnExchange?.let { throw it }
            check(app == this.app)
            check(redirectUri == registeredRedirect)
            return "remote-access-token"
        }

        override fun verifyCredentials(host: String, accessToken: String): FediverseAccount {
            verifiedToken = accessToken
            return account
        }
    }

    private class FakeFediverseStore : FediverseStore {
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

    private data class Wired(
        val service: FediverseService,
        val client: FakeFediverseClient,
        val store: FakeFediverseStore,
        val accounts: FakeAccountStore,
    )

    private fun wire(accounts: FakeAccountStore = FakeAccountStore()): Wired {
        val client = FakeFediverseClient()
        val store = FakeFediverseStore()
        val service =
            FediverseService(client, store, accounts, hasher, totpStore = null, clock = clock, publicBase = publicBase)
        return Wired(service, client, store, accounts)
    }

    private fun stateOf(authorizeUrl: String): String = Regex("state=([^&]+)$").find(authorizeUrl)!!.groupValues[1]

    private fun roundTrip(
        service: FediverseService,
        host: String = "mastodon.social",
        returnPath: String? = null,
    ): FediverseSignIn {
        val start = service.start(host, returnPath)
        return service.finish(stateOf(start.authorizeUrl), code = "the-code", error = null)
    }

    @Test
    fun startRegistersAppAndStoresPending() {
        val w = wire()
        val result = w.service.start("@alice@mastodon.social", returnPath = "/times-up/")
        assertEquals("mastodon.social", result.host)
        assertEquals(1, w.client.appCalls)
        assertEquals("mastodon.social", w.client.registeredHost)
        assertEquals(callback, w.client.registeredRedirect)
        assertTrue(result.authorizeUrl.startsWith("https://mastodon.social/oauth/authorize?"))
        assertTrue(result.authorizeUrl.contains("response_type=code"))
        assertTrue(result.authorizeUrl.contains("scope=read%3Aaccounts"))
        assertEquals(1, w.store.pending.size)
        val pending = w.store.pending.values.first()
        assertEquals("app-secret", pending.clientSecret) // short-lived app secret, never a user token
        assertEquals("/times-up/", pending.returnPath)
    }

    @Test
    fun stateIsSingleUseAndHashed() {
        val w = wire()
        val state = stateOf(w.service.start("mastodon.social", null).authorizeUrl)
        val store = w.store
        assertFalse(store.pending.containsKey(state))
        assertTrue(store.pending.containsKey(sha256Hex(state)))
        w.service.finish(state, "c", null) // first use ok
        assertTrue(store.pending.isEmpty()) // consumed
        assertFailsWith<FediverseException> { w.service.finish(state, "c", null) } // replay rejected
    }

    @Test
    fun startRejectsBadHostWithoutOutboundCall() {
        val w = wire()
        for (bad in listOf(
            "http://localhost",
            "127.0.0.1",
            "not a host",
            "mastodon.social:8443",
            "localhost",
            "mastodon.local",
        )) {
            assertEquals(FEDIVERSE_ERR_HOST, assertFailsWith<FediverseException> { w.service.start(bad, null) }.code)
        }
        assertEquals(0, w.client.appCalls)
    }

    @Test
    fun unsafeReturnPathIsNotStored() {
        val w = wire()
        val store = w.store
        w.service.start("mastodon.social", returnPath = "https://evil.example")
        assertNull(store.pending.values.first().returnPath)
        store.pending.clear()
        w.service.start("mastodon.social", returnPath = "//evil.example")
        assertNull(store.pending.values.first().returnPath)
    }

    @Test
    fun callbackProvisionsNewAccount() {
        val w = wire()
        val signedIn = assertIs<FediverseSignIn.SignedIn>(roundTrip(w.service))
        val user = w.accounts.findById(signedIn.userId)
        assertNotNull(user)
        assertEquals("alice", user.username)
        // random unusable hash; no password can match it
        assertFalse(hasher.verify("anything", user.passwordHash))
        assertFalse(user.passwordHash == user.username)
        val store = w.store
        assertEquals(setOf("mastodon.social" to "remote-1"), store.identities.keys)
        // in-memory remote token goes only to verify_credentials; nothing persisted
        assertEquals("remote-access-token", w.client.verifiedToken)
        assertFalse(store.pending.values.any { it.clientSecret.contains("remote-access-token") })
    }

    @Test
    fun callbackReturnsSafeReturnPath() {
        val w = wire()
        val signedIn = assertIs<FediverseSignIn.SignedIn>(roundTrip(w.service, returnPath = "/times-up/"))
        assertEquals("/times-up/", signedIn.returnPath)
    }

    @Test
    fun longReturnPathSurvives() {
        // A fediverse sign-in started from an OAuth deep link (measured 287
        // chars in the app) must return there, not fall back to the app root.
        val w = wire()
        val deep = "/user-api/oauth/authorize?" + "a".repeat(300)
        val signedIn = assertIs<FediverseSignIn.SignedIn>(roundTrip(w.service, returnPath = deep))
        assertEquals(deep, signedIn.returnPath)
    }

    @Test
    fun returningUserIsNotReprovisioned() {
        val w = wire()
        val first = assertIs<FediverseSignIn.SignedIn>(roundTrip(w.service))
        val second = assertIs<FediverseSignIn.SignedIn>(roundTrip(w.service))
        assertEquals(first.userId, second.userId)
        assertEquals(1, w.store.identities.size)
    }

    @Test
    fun sameHandleOnDifferentHostIsADifferentIdentity() {
        val accounts = FakeAccountStore()
        val store = FakeFediverseStore()
        val a = FediverseService(FakeFediverseClient(), store, accounts, hasher, null, clock, publicBase)
        val b = FediverseService(
            FakeFediverseClient().also { it.account = FediverseAccount("remote-9", "alice", "alice") },
            store,
            accounts,
            hasher,
            null,
            clock,
            publicBase,
        )
        val ra = assertIs<FediverseSignIn.SignedIn>(roundTrip(a, host = "mastodon.social"))
        val rb = assertIs<FediverseSignIn.SignedIn>(roundTrip(b, host = "fosstodon.org"))
        assertTrue(ra.userId != rb.userId)
        assertEquals("alice", accounts.findByUsername("alice")?.username)
        assertEquals("alice2", accounts.findByUsername("alice2")?.username)
        assertEquals(2, store.identities.size)
    }

    @Test
    fun fediverseNameDoesNotClaimExistingLocal() {
        val accounts = FakeAccountStore()
        accounts.createUser("alice", "some-password-hash")
        val w = wire(accounts)
        val signedIn = assertIs<FediverseSignIn.SignedIn>(roundTrip(w.service))
        assertEquals("some-password-hash", accounts.findByUsername("alice")!!.passwordHash)
        assertEquals("alice2", accounts.findById(signedIn.userId)!!.username)
        assertTrue(signedIn.userId != accounts.findByUsername("alice")!!.id)
    }

    @Test
    fun missingOrReplayedOrUnknownStateIsRejected() {
        val w = wire()
        val state = stateOf(w.service.start("mastodon.social", null).authorizeUrl)
        w.service.finish(state, "c", null)
        assertEquals(
            FEDIVERSE_ERR_STATE,
            assertFailsWith<FediverseException> {
                w.service.finish(state, "c", null)
            }.code,
        )
        assertEquals(
            FEDIVERSE_ERR_STATE,
            assertFailsWith<FediverseException> {
                w.service.finish("nope", "c", null)
            }.code,
        )
        assertEquals(
            FEDIVERSE_ERR_STATE,
            assertFailsWith<FediverseException> {
                w.service.finish(null, "c", null)
            }.code,
        )
        // missing code
        val s2 = stateOf(w.service.start("mastodon.social", null).authorizeUrl)
        assertEquals(FEDIVERSE_ERR_STATE, assertFailsWith<FediverseException> { w.service.finish(s2, null, null) }.code)
    }

    @Test
    fun deniedAndRemoteFailuresAreFixedCodes() {
        val w = wire()
        val state = stateOf(w.service.start("mastodon.social", null).authorizeUrl)
        assertEquals(
            FEDIVERSE_ERR_DENIED,
            assertFailsWith<FediverseException> {
                w.service.finish(state, null, "access_denied")
            }.code,
        )

        val w2 = wire()
        w2.client.throwOnExchange = FediverseException(FEDIVERSE_ERR_REMOTE)
        val s2 = stateOf(w2.service.start("mastodon.social", null).authorizeUrl)
        assertEquals(
            FEDIVERSE_ERR_REMOTE,
            assertFailsWith<FediverseException> {
                w2.service.finish(s2, "c", null)
            }.code,
        )
    }

    @Test
    fun totpRequiredWhenLocalTotpEnabled() {
        val accounts = FakeAccountStore()
        val w = wire(accounts)
        val first = assertIs<FediverseSignIn.SignedIn>(roundTrip(w.service))
        accounts.setTotpEnabled(first.userId, true)
        val result = roundTrip(w.service)
        assertIs<FediverseSignIn.NeedsTotp>(result)
    }

    @Test
    fun lockedAccountCannotSignIn() {
        val accounts = FakeAccountStore()
        val w = wire(accounts)
        val first = assertIs<FediverseSignIn.SignedIn>(roundTrip(w.service))
        // lock the user far in the future
        accounts.writeLockout(
            first.userId,
            userapi.domain.LockoutState(failedLogins = 99, lockedUntil = now.plusSeconds(3600)),
        )
        assertEquals(FEDIVERSE_ERR_REMOTE, assertFailsWith<FediverseException> { roundTrip(w.service) }.code)
    }

    @Test
    fun callbackErrorEmptyStringIsNotDenied() {
        val w = wire()
        val state = stateOf(w.service.start("mastodon.social", null).authorizeUrl)
        // empty `error` is treated as absent
        assertIs<FediverseSignIn.SignedIn>(w.service.finish(state, "c", ""))
    }

    @Test
    fun nullReturnPathYieldsNull() {
        val w = wire()
        val signedIn = assertIs<FediverseSignIn.SignedIn>(roundTrip(w.service, returnPath = null))
        assertNull(signedIn.returnPath)
    }

    @Test
    fun expiredPendingIsRejected() {
        val accounts = FakeAccountStore()
        val store = FakeFediverseStore()
        val client = FakeFediverseClient()
        val startService = FediverseService(client, store, accounts, hasher, null, clock, publicBase)
        val state = stateOf(startService.start("mastodon.social", null).authorizeUrl)
        val lateClock = Clock.fixed(now.plusSeconds((FEDIVERSE_PENDING_MAX_AGE_SEC + 60).toLong()), ZoneOffset.UTC)
        val lateService = FediverseService(client, store, accounts, hasher, null, lateClock, publicBase)
        assertEquals(
            FEDIVERSE_ERR_STATE,
            assertFailsWith<FediverseException> { lateService.finish(state, "c", null) }.code,
        )
    }

    @Test
    fun blankAcctFallsBackToUsername() {
        val w = wire()
        w.client.account = FediverseAccount(id = "remote-2", username = "bob", acct = "")
        val signedIn = assertIs<FediverseSignIn.SignedIn>(roundTrip(w.service))
        assertEquals("bob", w.accounts.findById(signedIn.userId)!!.username)
    }

    @Test
    fun blankStateOrCodeIsRejected() {
        val w = wire()
        val state = stateOf(w.service.start("mastodon.social", null).authorizeUrl)
        assertEquals(FEDIVERSE_ERR_STATE, assertFailsWith<FediverseException> { w.service.finish("", "c", null) }.code)
        assertEquals(
            FEDIVERSE_ERR_STATE,
            assertFailsWith<FediverseException> {
                w.service.finish(state, "", null)
            }.code,
        )
    }

    @Test
    fun websiteFollowsPublicBase() {
        val w = wire()
        w.service.start("mastodon.social", null)
        assertEquals(publicBase, w.client.registeredWebsite)
        val trailing = FediverseService(w.client, w.store, w.accounts, hasher, null, clock, "$publicBase/")
        trailing.start("mastodon.social", null)
        assertEquals(publicBase, w.client.registeredWebsite)
        assertEquals("$publicBase/external/fediverse/callback", trailing.redirectUri)
    }

    @Test
    fun blankPublicBaseSendsNoWebsite() {
        val client = FakeFediverseClient()
        val service =
            FediverseService(
                client,
                FakeFediverseStore(),
                FakeAccountStore(),
                hasher,
                null,
                clock,
                "",
            )
        // publicBase "" trims to blank, so website is null and the callback is root-relative
        assertEquals("/external/fediverse/callback", service.redirectUri)
        service.start("mastodon.social", null)
        assertNull(client.registeredWebsite)
    }

    @Test
    fun missingUserAfterResolveIsRemoteError() {
        // The linked user vanished between resolve and load: no account, no session.
        val accounts = FakeAccountStore()
        val store = FakeFediverseStore()
        val ghost = UUID.randomUUID()
        store.identities["mastodon.social" to "remote-1"] = ghost
        val service = FediverseService(FakeFediverseClient(), store, accounts, hasher, null, clock, publicBase)
        val state = stateOf(service.start("mastodon.social", null).authorizeUrl)
        assertEquals(
            FEDIVERSE_ERR_REMOTE,
            assertFailsWith<FediverseException> {
                service.finish(state, "c", null)
            }.code,
        )
    }

    @Test
    fun exhaustedUsernamesAreRemoteError() {
        // Every candidate name is taken: derive gives up after 50 collisions.
        val alwaysTaken = object : AccountStore by FakeAccountStore() {
            override fun findByUsername(username: String): StoredUser? =
                StoredUser(UUID.randomUUID(), username, "x", 0, null)
        }
        val service =
            FediverseService(FakeFediverseClient(), FakeFediverseStore(), alwaysTaken, hasher, null, clock, publicBase)
        val state = stateOf(service.start("mastodon.social", null).authorizeUrl)
        assertEquals(
            FEDIVERSE_ERR_REMOTE,
            assertFailsWith<FediverseException> {
                service.finish(state, "c", null)
            }.code,
        )
    }

    @Test
    fun createUserRaceExhaustionIsRemoteError() {
        // Username lookups miss but creation always loses the race: no account after 5 tries.
        val neverCreates = object : AccountStore by FakeAccountStore() {
            override fun createUser(username: String, passwordHash: String): UUID? = null
        }
        val service =
            FediverseService(FakeFediverseClient(), FakeFediverseStore(), neverCreates, hasher, null, clock, publicBase)
        val state = stateOf(service.start("mastodon.social", null).authorizeUrl)
        assertEquals(
            FEDIVERSE_ERR_REMOTE,
            assertFailsWith<FediverseException> {
                service.finish(state, "c", null)
            }.code,
        )
    }

    @Test
    fun linkRaceUsesWinner() {
        // Another replica linked first: linkIdentity refuses, the winner's id is returned.
        val accounts = FakeAccountStore()
        val winner = accounts.createUser("winner", "hash")!!
        val store = FakeFediverseStore()
        val racy = object : FediverseStore by store {
            override fun linkIdentity(userId: UUID, host: String, remoteAccountId: String, acct: String): Boolean =
                false
            override fun findIdentity(host: String, remoteAccountId: String): UUID? = winner
        }
        val service = FediverseService(FakeFediverseClient(), racy, accounts, hasher, null, clock, publicBase)
        val signedIn = assertIs<FediverseSignIn.SignedIn>(roundTrip(service))
        assertEquals(winner, signedIn.userId)
    }

    @Test
    fun linkRaceWithoutWinnerRetries() {
        // First link loses with no winner yet; the retry links normally.
        val accounts = FakeAccountStore()
        val store = FakeFediverseStore()
        var calls = 0
        val racy = object : FediverseStore by store {
            override fun linkIdentity(userId: UUID, host: String, remoteAccountId: String, acct: String): Boolean {
                calls++
                if (calls == 1) return false
                return store.linkIdentity(userId, host, remoteAccountId, acct)
            }
        }
        val service = FediverseService(FakeFediverseClient(), racy, accounts, hasher, null, clock, publicBase)
        val signedIn = assertIs<FediverseSignIn.SignedIn>(roundTrip(service))
        assertNotNull(accounts.findById(signedIn.userId))
        assertEquals(1, store.identities.size)
    }

    @Test
    fun totpStoreSecretRequiresChallenge() {
        // user.totpEnabled is false, but the totp store holds a secret: still NeedsTotp.
        val accounts = FakeAccountStore()
        val store = FakeFediverseStore()
        val totp = object : TotpStore {
            override fun setPendingSecret(userId: UUID, secret: String) = Unit
            override fun pendingSecret(userId: UUID): String? = null
            override fun enableSecret(userId: UUID, secret: String) = Unit
            override fun enabledSecret(userId: UUID): String? = "secret"
            override fun replaceBackupHashes(userId: UUID, hashes: List<String>) = Unit
            override fun consumeBackupHash(userId: UUID, codeHash: String): Boolean = false
            override fun insertChallenge(userId: UUID, tokenHash: String, expiresAt: Instant) = Unit
            override fun findChallenge(tokenHash: String, now: Instant): UUID? = null
            override fun deleteChallenge(tokenHash: String) = Unit
        }
        val service = FediverseService(FakeFediverseClient(), store, accounts, hasher, totp, clock, publicBase)
        assertIs<FediverseSignIn.NeedsTotp>(roundTrip(service))
    }
}
