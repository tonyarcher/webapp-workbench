package userapi.accounts

import userapi.domain.FEDIVERSE_ERR_DENIED
import userapi.domain.FEDIVERSE_ERR_HOST
import userapi.domain.FEDIVERSE_ERR_REMOTE
import userapi.domain.FEDIVERSE_ERR_STATE
import userapi.domain.FEDIVERSE_OAUTH_SCOPE
import userapi.domain.FEDIVERSE_PENDING_MAX_AGE_SEC
import userapi.domain.PasswordHasher
import userapi.domain.clearFailures
import userapi.domain.deriveLocalUsername
import userapi.domain.isLocked
import userapi.domain.newToken
import userapi.domain.normalizeInstanceHost
import userapi.domain.safeReturnPath
import userapi.domain.sha256Hex
import java.net.URLEncoder
import java.time.Clock
import java.time.Duration
import java.util.UUID

/** A started fediverse sign-in. */
data class FediverseStart(val authorizeUrl: String, val host: String)

/** Outcome of a validated fediverse callback. */
sealed interface FediverseSignIn {
    val userId: UUID
    val returnPath: String?

    /** A session may be issued. */
    data class SignedIn(override val userId: UUID, override val returnPath: String?) : FediverseSignIn

    /** The linked local account has TOTP; a challenge must still be satisfied. */
    data class NeedsTotp(override val userId: UUID, override val returnPath: String?) : FediverseSignIn
}

/**
 * Fediverse sign-in on top of [FediverseClient].
 *
 * Mastodon is an upstream credential check, not a second issuer. Only a stable
 * `(host, remote_account_id)` link is persisted; access and refresh tokens are
 * never stored. The remote access token lives in a local variable for two calls
 * (`/oauth/token` then `verify_credentials`) and is discarded. A first-time
 * account is provisioned with a random, unusable Argon2 password hash.
 */
class FediverseService(
    private val client: FediverseClient,
    private val fediverseStore: FediverseStore,
    private val accountStore: AccountStore,
    private val hasher: PasswordHasher,
    private val totpStore: TotpStore?,
    private val clock: Clock,
    private val publicBase: String,
    private val clientName: String = "workbench",
) {
    /** Exactly what is registered with the instance and sent to `/oauth/token`. */
    val redirectUri: String = "${publicBase.trimEnd('/')}/external/fediverse/callback"

    fun start(host: String, returnPath: String?): FediverseStart {
        val normalized = normalizeInstanceHost(host) ?: throw FediverseException(FEDIVERSE_ERR_HOST)
        val now = clock.instant()
        fediverseStore.deleteExpiredPending(now)
        val app = client.registerApp(normalized, redirectUri, clientName, publicBase.trimEnd('/').ifBlank { null })
        val state = newToken()
        fediverseStore.createPending(
            stateHash = sha256Hex(state),
            host = normalized,
            clientId = app.clientId,
            clientSecret = app.clientSecret,
            returnPath = safeReturnPath(returnPath),
            expiresAt = now.plus(Duration.ofSeconds(FEDIVERSE_PENDING_MAX_AGE_SEC.toLong())),
        )
        return FediverseStart(authorizeUrl = authorizeUrl(normalized, app.clientId, state), host = normalized)
    }

    fun finish(state: String?, code: String?, error: String?): FediverseSignIn {
        val callback = requireValidCallback(state, code, error)
        val pending = fediverseStore.takePending(sha256Hex(callback.first), clock.instant())
            ?: throw FediverseException(FEDIVERSE_ERR_STATE)
        // `state` match is `sha256(state) == pending.stateHash`, already established by the lookup.
        return complete(pending, callback.second)
    }

    /** Split out so `finish` stays within throw budget; pure argument checks, no I/O. */
    private fun requireValidCallback(state: String?, code: String?, error: String?): Pair<String, String> {
        if (!error.isNullOrBlank()) throw FediverseException(FEDIVERSE_ERR_DENIED)
        if (state.isNullOrBlank() || code.isNullOrBlank()) throw FediverseException(FEDIVERSE_ERR_STATE)
        return state to code
    }

    private fun complete(pending: FediversePending, code: String): FediverseSignIn {
        val now = clock.instant()
        val accessToken = client.exchangeCode(
            pending.host,
            FediverseApp(pending.clientId, pending.clientSecret),
            redirectUri,
            code,
        )
        val remote = client.verifyCredentials(pending.host, accessToken)
        val userId = resolveOrCreate(pending.host, remote)
        val user = accountStore.findById(userId) ?: throw FediverseException(FEDIVERSE_ERR_REMOTE)
        if (isLocked(now, user.lockedUntil)) throw FediverseException(FEDIVERSE_ERR_REMOTE)
        val returnPath = safeReturnPath(pending.returnPath)
        if (totpRequired(user)) return FediverseSignIn.NeedsTotp(userId, returnPath)
        accountStore.writeLockout(user.id, clearFailures())
        return FediverseSignIn.SignedIn(userId, returnPath)
    }

    /** `acct` for the linked user; identity key is `(host, remote_account_id)`. */
    private fun resolveOrCreate(host: String, remote: FediverseAccount): UUID {
        fediverseStore.findIdentity(host, remote.id)?.let { return it }
        val nameSource = remote.acct.ifBlank { remote.username }
        repeat(MAX_PROVISION_ATTEMPTS) {
            val username = deriveLocalUsername(nameSource) { accountStore.findByUsername(it) != null }
                ?: throw FediverseException(FEDIVERSE_ERR_REMOTE)
            // password_hash is NOT NULL; a random secret no password can match. Never recoverable.
            val userId = accountStore.createUser(username, hasher.hash(newToken()))
            if (userId != null) {
                if (fediverseStore.linkIdentity(userId, host, remote.id, remote.acct)) return userId
                // Lost a race to link; use the winner. The freshly created user is left unlinked.
                fediverseStore.findIdentity(host, remote.id)?.let { return it }
            }
        }
        throw FediverseException(FEDIVERSE_ERR_REMOTE)
    }

    private fun totpRequired(user: StoredUser): Boolean = user.totpEnabled || totpStore?.enabledSecret(user.id) != null

    private fun authorizeUrl(host: String, clientId: String, state: String): String {
        val params = listOf(
            "response_type" to "code",
            "client_id" to clientId,
            "redirect_uri" to redirectUri,
            "scope" to FEDIVERSE_OAUTH_SCOPE,
            "state" to state,
        ).joinToString("&") { (k, v) -> enc(k) + "=" + enc(v) }
        return "https://$host/oauth/authorize?$params"
    }

    private fun enc(value: String): String = URLEncoder.encode(value, Charsets.UTF_8)

    private companion object {
        const val MAX_PROVISION_ATTEMPTS: Int = 5
    }
}
