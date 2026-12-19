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

/**
 * Soft pointer to source data owned elsewhere. [sourceId] is deliberately
 * text: it may be a Times Up article UUID, a federated ap_id, or another
 * broker-local id. Deleting or never creating the target must not break the
 * interest graph.
 */
@Entity
@Table(name = "source_refs")
class SourceRefEntity(
    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    var id: UUID? = null,
    @Column(name = "user_id", nullable = false)
    var userId: UUID = UUID(0, 0),
    @Column(name = "interest_kind", length = 32)
    var interestKind: String? = null,
    @Column(name = "interest_key", length = 255)
    var interestKey: String? = null,
    @Column(name = "source_kind", nullable = false, length = 64)
    var sourceKind: String = "",
    @Column(name = "source_id", nullable = false, length = 512)
    var sourceId: String = "",
    var url: String? = null,
    @Column(nullable = false)
    var title: String = "",
    @Column(name = "published_at")
    var publishedAt: Instant? = null,
    var score: Double? = null,
    var reason: String? = null,
    @Column(name = "created_at", nullable = false)
    var createdAt: Instant = Instant.now(),
)

interface SourceRefRepo : JpaRepository<SourceRefEntity, UUID> {
    fun findByUserIdOrderByPublishedAtDesc(userId: UUID): List<SourceRefEntity>
    fun findBySourceIdIn(sourceIds: Collection<String>): List<SourceRefEntity>

    @Query(
        "select new siloapi.interests.AggregatedRefScore(r.sourceKind, r.sourceId, sum(r.score)) " +
            "from SourceRefEntity r group by r.sourceKind, r.sourceId " +
            "order by coalesce(sum(r.score), 0.0) desc, r.sourceId asc",
    )
    fun findAggregatedRefScores(pageable: Pageable): List<AggregatedRefScore>
    fun deleteByUserId(userId: UUID)

    @Query("select count(distinct r.userId) from SourceRefEntity r")
    fun countDistinctUsers(): Long

    @Query(
        value = "select coalesce(max(c), 0) from (select count(*) as c from source_refs group by user_id) t",
        nativeQuery = true,
    )
    fun maxRowsPerUser(): Long
}
