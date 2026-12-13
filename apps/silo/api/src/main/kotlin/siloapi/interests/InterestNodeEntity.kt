package siloapi.interests

import jakarta.persistence.Column
import jakarta.persistence.Entity
import jakarta.persistence.GeneratedValue
import jakarta.persistence.GenerationType
import jakarta.persistence.Id
import jakarta.persistence.Table
import org.springframework.data.jpa.repository.JpaRepository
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
    fun deleteByUserId(userId: UUID)
}
