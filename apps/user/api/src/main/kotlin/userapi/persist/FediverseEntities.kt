package userapi.persist

import jakarta.persistence.Column
import jakarta.persistence.Entity
import jakarta.persistence.GeneratedValue
import jakarta.persistence.GenerationType
import jakarta.persistence.Id
import jakarta.persistence.Table
import java.time.Instant
import java.util.UUID

/** A stable link from a remote fediverse account to a local user. No token material. */
@Entity
@Table(name = "fediverse_identities")
class FediverseIdentityEntity(
    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    var id: UUID? = null,
    @Column(name = "user_id", nullable = false)
    var userId: UUID? = null,
    @Column(nullable = false)
    var host: String = "",
    @Column(name = "remote_account_id", nullable = false)
    var remoteAccountId: String = "",
    @Column(nullable = false)
    var acct: String = "",
    @Column(name = "created_at", nullable = false)
    var createdAt: Instant = Instant.now(),
)

/** An in-flight fediverse sign-in. `stateHash` is sha256(state); `clientSecret` is short-lived. */
@Entity
@Table(name = "fediverse_pending")
class FediversePendingEntity(
    @Id
    @Column(name = "state_hash")
    var stateHash: String = "",
    @Column(nullable = false)
    var host: String = "",
    @Column(name = "client_id", nullable = false)
    var clientId: String = "",
    @Column(name = "client_secret", nullable = false)
    var clientSecret: String = "",
    @Column(name = "return_path")
    var returnPath: String? = null,
    @Column(name = "expires_at", nullable = false)
    var expiresAt: Instant = Instant.now(),
)
