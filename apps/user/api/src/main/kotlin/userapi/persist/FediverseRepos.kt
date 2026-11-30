package userapi.persist

import org.springframework.data.jpa.repository.JpaRepository
import org.springframework.data.jpa.repository.Modifying
import org.springframework.data.jpa.repository.Query
import java.time.Instant
import java.util.UUID

interface FediverseIdentityRepo : JpaRepository<FediverseIdentityEntity, UUID> {
    fun findByHostAndRemoteAccountId(host: String, remoteAccountId: String): FediverseIdentityEntity?
}

interface FediversePendingRepo : JpaRepository<FediversePendingEntity, String> {
    /**
     * Consume one unexpired pending row atomically. Single `DELETE ... RETURNING`
     * so a replayed callback cannot use the same state twice and expired rows
     * are never handed back. Matches [WebauthnChallengeRepo.takeChallenge].
     */
    @Query(
        value = "DELETE FROM fediverse_pending WHERE state_hash = :state AND expires_at > :now RETURNING *",
        nativeQuery = true,
    )
    fun takePending(state: String, now: Instant): FediversePendingEntity?

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("DELETE FROM FediversePendingEntity p WHERE p.expiresAt <= :now")
    fun deleteExpired(now: Instant): Int
}
