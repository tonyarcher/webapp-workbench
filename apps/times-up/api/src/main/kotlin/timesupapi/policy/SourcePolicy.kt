package timesupapi.policy

import jakarta.persistence.Column
import jakarta.persistence.Entity
import jakarta.persistence.Id
import jakarta.persistence.Table
import org.springframework.data.jpa.repository.JpaRepository
import java.util.UUID

/** Per-user source rules: domain allow/deny lists and paused connector kinds.
 *  Enforced at follow time (the feed pool is global, so these govern what
 *  this user may add, not what the poller fetches for others). */
@Entity
@Table(name = "source_policies")
class SourcePolicyEntity(
    @Id
    @Column(name = "user_id")
    var userId: UUID = UUID(0, 0),
    @Column(name = "denied_hosts", nullable = false, columnDefinition = "TEXT")
    var deniedHosts: String = "",
    @Column(name = "allowed_hosts", nullable = false, columnDefinition = "TEXT")
    var allowedHosts: String = "",
    @Column(name = "paused_kinds", nullable = false, columnDefinition = "TEXT")
    var pausedKinds: String = "",
)

interface SourcePolicyRepo : JpaRepository<SourcePolicyEntity, UUID>
