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
@Table(name = "interest_mutes")
@IdClass(InterestMuteId::class)
class InterestMuteEntity(
    @Id
    @Column(name = "user_id", nullable = false)
    var userId: UUID = UUID(0, 0),
    @Id
    @Column(name = "muted_key", nullable = false, length = 255)
    var mutedKey: String = "",
    @Column(name = "created_at", nullable = false)
    var createdAt: Instant = Instant.now(),
)

data class InterestMuteId(var userId: UUID = UUID(0, 0), var mutedKey: String = "") : Serializable {
    companion object {
        private const val serialVersionUID: Long = 1L
    }
}

interface InterestMuteRepo : JpaRepository<InterestMuteEntity, InterestMuteId> {
    fun findByUserId(userId: UUID): List<InterestMuteEntity>
    fun deleteByUserId(userId: UUID)

    @Query("select count(distinct m.userId) from InterestMuteEntity m")
    fun countDistinctUsers(): Long

    @Query(
        value = "select coalesce(max(c), 0) from (select count(*) as c from interest_mutes group by user_id) t",
        nativeQuery = true,
    )
    fun maxRowsPerUser(): Long
}
