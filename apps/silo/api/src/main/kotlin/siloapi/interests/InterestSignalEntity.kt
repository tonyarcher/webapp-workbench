package siloapi.interests

import jakarta.persistence.Column
import jakarta.persistence.Entity
import jakarta.persistence.GeneratedValue
import jakarta.persistence.GenerationType
import jakarta.persistence.Id
import jakarta.persistence.Table
import org.springframework.data.jpa.repository.JpaRepository
import org.springframework.data.jpa.repository.Query
import java.time.Instant
import java.util.UUID

@Entity
@Table(name = "interest_signals")
class InterestSignalEntity(
    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    var id: UUID? = null,
    @Column(name = "user_id", nullable = false)
    var userId: UUID = UUID(0, 0),
    @Column(nullable = false, length = 32)
    var kind: String = "",
    @Column(nullable = false, length = 255)
    var key: String = "",
    @Column(nullable = false, length = 64)
    var action: String = "",
    @Column(length = 200)
    var detail: String? = null,
    @Column(name = "created_at", nullable = false)
    var createdAt: Instant = Instant.now(),
)

interface InterestSignalRepo : JpaRepository<InterestSignalEntity, UUID> {
    fun findByUserIdOrderByCreatedAtDesc(userId: UUID): List<InterestSignalEntity>
    fun deleteByUserId(userId: UUID)

    @Query("select count(distinct s.userId) from InterestSignalEntity s")
    fun countDistinctUsers(): Long

    @Query(
        value = "select coalesce(max(c), 0) from (select count(*) as c from interest_signals group by user_id) t",
        nativeQuery = true,
    )
    fun maxRowsPerUser(): Long
}
