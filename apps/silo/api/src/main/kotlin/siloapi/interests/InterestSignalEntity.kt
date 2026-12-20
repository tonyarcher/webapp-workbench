package siloapi.interests

import jakarta.persistence.Column
import jakarta.persistence.Entity
import jakarta.persistence.Id
import jakarta.persistence.IdClass
import jakarta.persistence.Table
import org.springframework.data.jpa.repository.JpaRepository
import org.springframework.data.jpa.repository.Query
import java.io.Serializable
import java.time.Instant
import java.util.UUID

@Entity
@Table(name = "interest_signal_aggregates")
@IdClass(InterestSignalId::class)
class InterestSignalEntity(
    @Id
    @Column(name = "user_id", nullable = false)
    var userId: UUID = UUID(0, 0),
    @Id
    @Column(nullable = false, length = 32)
    var kind: String = "",
    @Id
    @Column(nullable = false, length = 255)
    var key: String = "",
    @Column(name = "action_count", nullable = false)
    var actionCount: Int = 0,
    @Column(name = "last_action", nullable = false, length = 64)
    var lastAction: String = "",
    @Column(name = "updated_at", nullable = false)
    var updatedAt: Instant = Instant.now(),
)

data class InterestSignalId(var userId: UUID = UUID(0, 0), var kind: String = "", var key: String = "") :
    Serializable {
    companion object {
        private const val serialVersionUID: Long = 1L
    }
}

interface InterestSignalRepo : JpaRepository<InterestSignalEntity, InterestSignalId> {
    fun findByUserId(userId: UUID): List<InterestSignalEntity>
    fun deleteByUserId(userId: UUID)

    @Query("select count(distinct s.userId) from InterestSignalEntity s")
    fun countDistinctUsers(): Long

    @Query(
        value =
        "select coalesce(max(c), 0) from " +
            "(select count(*) as c from interest_signal_aggregates group by user_id) t",
        nativeQuery = true,
    )
    fun maxRowsPerUser(): Long
}
