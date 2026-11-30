package userapi.accounts

import org.springframework.dao.DataIntegrityViolationException
import org.springframework.transaction.annotation.Transactional
import userapi.persist.FediverseIdentityEntity
import userapi.persist.FediverseIdentityRepo
import userapi.persist.FediversePendingEntity
import userapi.persist.FediversePendingRepo
import java.time.Instant
import java.util.UUID

open class JpaFediverseStore(
    private val pending: FediversePendingRepo,
    private val identities: FediverseIdentityRepo,
) : FediverseStore {
    override fun createPending(
        stateHash: String,
        host: String,
        clientId: String,
        clientSecret: String,
        returnPath: String?,
        expiresAt: Instant,
    ) {
        pending.save(
            FediversePendingEntity(
                stateHash = stateHash,
                host = host,
                clientId = clientId,
                clientSecret = clientSecret,
                returnPath = returnPath,
                expiresAt = expiresAt,
            ),
        )
    }

    @Transactional
    override fun takePending(stateHash: String, now: Instant): FediversePending? =
        pending.takePending(stateHash, now)?.let {
            FediversePending(
                host = it.host,
                clientId = it.clientId,
                clientSecret = it.clientSecret,
                returnPath = it.returnPath,
            )
        }

    @Transactional
    override fun deleteExpiredPending(now: Instant) {
        pending.deleteExpired(now)
    }

    override fun findIdentity(host: String, remoteAccountId: String): UUID? =
        identities.findByHostAndRemoteAccountId(host, remoteAccountId)?.userId

    /**
     * No `@Transactional` here on purpose: the link attempt must run in its own
     * transaction (the repository default). `saveAndFlush` forces the INSERT
     * inside the try so a concurrent link's unique-constraint violation is
     * caught and reported as `false`. Inside a surrounding transaction the same
     * violation would mark the shared transaction rollback-only and the later
     * commit would throw past this catch. `JpaAccountStore.createUser` has no
     * surrounding transaction either, which is why its identical catch works.
     */
    override fun linkIdentity(userId: UUID, host: String, remoteAccountId: String, acct: String): Boolean = try {
        identities.saveAndFlush(
            FediverseIdentityEntity(userId = userId, host = host, remoteAccountId = remoteAccountId, acct = acct),
        )
        true
    } catch (_: DataIntegrityViolationException) {
        false
    }
}
