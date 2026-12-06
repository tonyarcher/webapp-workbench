package timesupapi.clusters
import jakarta.persistence.Column
import jakarta.persistence.Entity
import jakarta.persistence.Id
import jakarta.persistence.Table
import java.time.Instant

/** Cached M3 primer for one cluster; rebuilt when the version key moves. */
@Entity
@Table(name = "cluster_primers")
class ClusterPrimerEntity(
    @Id
    @Column(name = "cluster_id")
    var clusterId: String = "",
    @Column(name = "member_count", nullable = false)
    var memberCount: Int = 0,
    @Column(name = "last_seen_at", nullable = false)
    var lastSeenAt: Instant = Instant.now(),
    @Column(name = "generated_at", nullable = false)
    var generatedAt: Instant = Instant.now(),
    @Column(columnDefinition = "TEXT")
    var body: String = "[]",
)
