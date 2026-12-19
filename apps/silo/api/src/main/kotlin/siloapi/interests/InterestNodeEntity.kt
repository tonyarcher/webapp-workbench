package siloapi.interests

import jakarta.persistence.Column
import jakarta.persistence.Entity
import jakarta.persistence.GeneratedValue
import jakarta.persistence.GenerationType
import jakarta.persistence.Id
import jakarta.persistence.Table
import org.springframework.data.domain.Pageable
import org.springframework.data.jpa.repository.JpaRepository
import org.springframework.data.jpa.repository.Query
import java.time.Instant
import java.util.UUID

@Entity
@Table(name = "interest_nodes")
class InterestNodeEntity(
    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    var id: UUID? = null,
    @Column(name = "user_id", nullable = false)
    var userId: UUID = UUID(0, 0),
    @Column(nullable = false, length = 32)
    var kind: String = "",
    @Column(nullable = false, length = 255)
    var key: String = "",
    @Column(nullable = false, length = 255)
    var label: String = "",
    @Column(nullable = false)
    var weight: Double = 1.0,
    @Column(nullable = false, length = 64)
    var origin: String = "import",
    @Column(nullable = false)
    var enabled: Boolean = true,
    @Column(name = "created_at", nullable = false)
    var createdAt: Instant = Instant.now(),
    @Column(name = "updated_at", nullable = false)
    var updatedAt: Instant = Instant.now(),
)

interface InterestNodeRepo : JpaRepository<InterestNodeEntity, UUID> {
    fun findByUserIdOrderByWeightDesc(userId: UUID): List<InterestNodeEntity>

    @Query(
        "select new siloapi.interests.AggregatedInterestCount(n.kind, n.key, max(n.label), count(distinct n.userId)) " +
            "from InterestNodeEntity n where n.enabled = true group by n.kind, n.key " +
            "order by count(distinct n.userId) desc, n.key asc",
    )
    fun findAggregatedInterests(pageable: Pageable): List<AggregatedInterestCount>
    fun deleteByUserId(userId: UUID)

    @Query("select count(distinct n.userId) from InterestNodeEntity n")
    fun countDistinctUsers(): Long

    @Query(
        value = "select coalesce(max(c), 0) from (select count(*) as c from interest_nodes group by user_id) t",
        nativeQuery = true,
    )
    fun maxRowsPerUser(): Long
}
