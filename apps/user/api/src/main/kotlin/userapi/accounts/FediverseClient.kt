package userapi.accounts

import userapi.domain.FEDIVERSE_ERR_REMOTE

/** The app registration an instance hands back; short-lived, per-login, never a user credential. */
data class FediverseApp(val clientId: String, val clientSecret: String)

/** The remote identity proved by `verify_credentials`. `acct` is display only. */
data class FediverseAccount(val id: String, val username: String, val acct: String)

/** A fediverse-login step failed; [code] is a fixed `FEDIVERSE_ERR_*`, safe for a user-facing redirect. */
class FediverseException(val code: String) : RuntimeException(code) {
    companion object {
        fun remote(): FediverseException = FediverseException(FEDIVERSE_ERR_REMOTE)
    }
}

/**
 * The Mastodon-compatible half of a fediverse sign-in.
 *
 * A seam so [FediverseService] is tested without a network. The implementation
 * returns no token material to callers beyond the single in-memory access token
 * handed straight to [verifyCredentials]; nothing is persisted.
 */
interface FediverseClient {
    /** `POST /api/v1/apps`. Registers a per-login app; no user data is sent. */
    fun registerApp(host: String, redirectUri: String, clientName: String, website: String?): FediverseApp

    /** `POST /oauth/token`, `grant_type=authorization_code`. Returns the access token; no refresh token is requested. */
    fun exchangeCode(host: String, app: FediverseApp, redirectUri: String, code: String): String

    /** `GET /api/v1/accounts/verify_credentials`. The `token` is used once and discarded. */
    fun verifyCredentials(host: String, accessToken: String): FediverseAccount
}
