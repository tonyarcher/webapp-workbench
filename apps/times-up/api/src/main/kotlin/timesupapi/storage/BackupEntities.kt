package timesupapi.storage

import jakarta.persistence.Column
import jakarta.persistence.Entity
import jakarta.persistence.GeneratedValue
import jakarta.persistence.GenerationType
import jakarta.persistence.Id
import jakarta.persistence.Table
import org.springframework.data.jpa.repository.JpaRepository
import java.time.Instant
import java.util.Optional
import java.util.UUID

/** Operator-attested backup facts (Q6): who recorded them, and when. */
@Entity
@Table(name = "backup_observations")
class BackupObservationEntity(
    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    var id: UUID? = null,
    @Column(name = "recorded_at", nullable = false)
    var recordedAt: Instant = Instant.now(),
    @Column(name = "duration_minutes", nullable = false)
    var durationMinutes: Int = 0,
    @Column(name = "age_minutes", nullable = false)
    var ageMinutes: Int = 0,
    @Column(name = "recorded_by", nullable = false)
    var recordedBy: UUID = UUID(0, 0),
)

interface BackupObservationRepo : JpaRepository<BackupObservationEntity, UUID> {
    fun findFirstByOrderByRecordedAtDesc(): Optional<BackupObservationEntity>

    fun findTop10ByOrderByRecordedAtDesc(): List<BackupObservationEntity>
}

/** One recorded restore-drill execution (Q6). */
@Entity
@Table(name = "drill_runs")
class DrillRunEntity(
    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    var id: UUID? = null,
    @Column(name = "ran_at", nullable = false)
    var ranAt: Instant = Instant.now(),
    @Column(nullable = false, length = 16)
    var result: String = "",
    @Column(length = 200)
    var detail: String? = null,
    @Column(name = "ran_by", nullable = false)
    var ranBy: UUID = UUID(0, 0),
)

interface DrillRunRepo : JpaRepository<DrillRunEntity, UUID> {
    fun findFirstByOrderByRanAtDesc(): Optional<DrillRunEntity>
}
