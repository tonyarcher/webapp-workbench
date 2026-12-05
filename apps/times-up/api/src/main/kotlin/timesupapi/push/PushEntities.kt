package timesupapi.push
import jakarta.persistence.Column
import jakarta.persistence.Entity
import jakarta.persistence.GeneratedValue
import jakarta.persistence.GenerationType
import jakarta.persistence.Id
import jakarta.persistence.Table
import jakarta.persistence.UniqueConstraint
import java.time.Instant
import java.util.UUID

@Entity
@Table(name = "push_subscriptions")
class PushSubscriptionEntity(
    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    var id: UUID? = null,
    @Column(name = "user_id", nullable = false)
    var userId: UUID = UUID(0, 0),
    var endpoint: String = "",
    var p256dh: String = "",
    var auth: String = "",
    @Column(name = "created_at")
    var createdAt: Instant = Instant.now(),
)

@Entity
@Table(
    name = "push_alert_state",
    uniqueConstraints = [UniqueConstraint(columnNames = ["user_id", "alert_id"])],
)
class PushAlertStateEntity(
    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    var id: UUID? = null,
    @Column(name = "user_id", nullable = false)
    var userId: UUID = UUID(0, 0),
    @Column(name = "alert_id", nullable = false)
    var alertId: UUID = UUID(0, 0),
    @Column(name = "hit_count", nullable = false)
    var hitCount: Int = 0,
)

@Entity
@Table(
    name = "push_cluster_state",
    uniqueConstraints = [UniqueConstraint(columnNames = ["user_id", "cluster_id"])],
)
class PushClusterStateEntity(
    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    var id: UUID? = null,
    @Column(name = "user_id", nullable = false)
    var userId: UUID = UUID(0, 0),
    @Column(name = "cluster_id", nullable = false)
    var clusterId: String = "",
    @Column(name = "member_count", nullable = false)
    var memberCount: Int = 0,
)
