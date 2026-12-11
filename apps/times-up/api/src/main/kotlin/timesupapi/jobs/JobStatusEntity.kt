package timesupapi.jobs

import jakarta.persistence.Column
import jakarta.persistence.Entity
import jakarta.persistence.Id
import jakarta.persistence.Table
import org.springframework.data.jpa.repository.JpaRepository
import java.time.Instant

/** Persisted scheduled-job status (Q4). Written only by JobRunRecorder. */
@Entity
@Table(name = "job_status")
class JobStatusEntity(
    @Id
    @Column(name = "job_id", nullable = false, length = 64)
    var jobId: String = "",
    @Column(name = "last_started_at")
    var lastStartedAt: Instant? = null,
    @Column(name = "last_finished_at")
    var lastFinishedAt: Instant? = null,
    @Column(name = "last_duration_ms")
    var lastDurationMs: Long? = null,
    @Column(name = "last_result", length = 16)
    var lastResult: String? = null,
    @Column(name = "consecutive_failures", nullable = false)
    var consecutiveFailures: Int = 0,
    @Column(name = "last_error", length = 200)
    var lastError: String? = null,
    @Column(nullable = false)
    var paused: Boolean = false,
    @Column(name = "updated_at", nullable = false)
    var updatedAt: Instant = Instant.now(),
)

interface JobStatusRepo : JpaRepository<JobStatusEntity, String>
