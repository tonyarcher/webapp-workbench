package userapi.accounts

import java.time.Instant
import java.util.UUID

/** An in-flight fediverse sign-in, taken once. No token material survives. */
data class FediversePending(val host: String, val clientId: String, val clientSecret: String, val returnPath: String?)

/**
 * Persistence for fediverse pending flows and the stable identity link.
 *
 * Pending `clientSecret` lives only for the flow window. Identity is keyed on
 * `(host, remote_account_id)`, never on a username. No fediverse token is stored.
 */
interface FediverseStore {
    fun createPending(
        stateHash: String,
        host: String,
        clientId: String,
        clientSecret: String,
        returnPath: String?,
        expiresAt: Instant,
    )

    /** Atomically consume one unexpired pending row; null if absent, expired, or already taken. */
    fun takePending(stateHash: String, now: Instant): FediversePending?

    fun deleteExpiredPending(now: Instant)

    /** The local user id linked to this remote identity, if any. */
    fun findIdentity(host: String, remoteAccountId: String): UUID?

    /** Link a remote identity to a local user; false if `(host, remoteAccountId)` is already linked. */
    fun linkIdentity(userId: UUID, host: String, remoteAccountId: String, acct: String): Boolean
}
