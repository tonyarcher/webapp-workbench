package timesupapi.interests

import org.springframework.data.jpa.repository.JpaRepository
import java.util.UUID

interface ImportBatchRepo : JpaRepository<ImportBatchEntity, UUID> {
    fun findByUserIdOrderByCreatedAtDesc(userId: UUID): List<ImportBatchEntity>
    fun findByUserIdAndFingerprint(userId: UUID, fingerprint: String): ImportBatchEntity?
    fun findByStateOrderByCreatedAtAsc(state: String): List<ImportBatchEntity>

    fun countByUserIdAndCreatedAtAfter(userId: UUID, after: java.time.Instant): Long
}
