package timesupapi.policy

import jakarta.persistence.Column
import jakarta.persistence.Entity
import jakarta.persistence.GeneratedValue
import jakarta.persistence.GenerationType
import jakarta.persistence.Id
import jakarta.persistence.Table
import org.springframework.data.domain.Pageable
import org.springframework.data.jpa.repository.JpaRepository
import java.time.Instant
import java.util.UUID

/** One user-visible connector action. Detail carries kind/host/slug only —
 *  never payloads, tokens, or article bodies. */
@Entity
@Table(name = "connector_audit")
class ConnectorAuditEntity(
    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    var id: UUID? = null,
    @Column(name = "user_id", nullable = false)
    var userId: UUID = UUID(0, 0),
    @Column(nullable = false)
    var action: String = "",
    @Column(nullable = false, columnDefinition = "TEXT")
    var detail: String = "",
    @Column(name = "created_at")
    var createdAt: Instant = Instant.now(),
) {
    fun toJson(): ConnectorAuditJson = ConnectorAuditJson(
        id = id?.toString().orEmpty(),
        action = action,
        detail = detail,
        createdAt = createdAt.toEpochMilli(),
    )
}

interface ConnectorAuditRepo : JpaRepository<ConnectorAuditEntity, UUID> {
    fun findByUserIdOrderByCreatedAtDesc(userId: UUID, pageable: Pageable): List<ConnectorAuditEntity>

    @org.springframework.transaction.annotation.Transactional
    @org.springframework.data.jpa.repository.Modifying
    @org.springframework.data.jpa.repository.Query("delete from ConnectorAuditEntity a where a.createdAt < :cutoff")
    fun deleteOlderThan(@org.springframework.data.repository.query.Param("cutoff") cutoff: java.time.Instant): Int
}
