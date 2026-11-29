package timesupapi.interests

import jakarta.persistence.Column
import jakarta.persistence.Entity
import jakarta.persistence.GeneratedValue
import jakarta.persistence.GenerationType
import jakarta.persistence.Id
import jakarta.persistence.Table
import java.time.Instant
import java.util.UUID

@Entity
@Table(name = "source_approvals")
class SourceApprovalEntity(
    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    var id: UUID? = null,
    @Column(name = "user_id", nullable = false)
    var userId: UUID = UUID.randomUUID(),
    @Column(name = "source_id", nullable = false)
    var sourceId: UUID = UUID.randomUUID(),
    @Column(name = "feed_id", nullable = false)
    var feedId: UUID = UUID.randomUUID(),
    @Column(name = "feed_url", nullable = false, length = 2048)
    var feedUrl: String = "",
    @Column(nullable = false)
    var created: Boolean = false,
    @Column(name = "approved_at", nullable = false)
    var approvedAt: Instant = Instant.now(),
    @Column(name = "undone_at")
    var undoneAt: Instant? = null,
)
