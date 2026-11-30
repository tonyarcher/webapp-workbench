package timesupapi.interests

import org.springframework.data.jpa.repository.JpaRepository
import java.util.UUID

/** Narrow progress projections for R22; keeps [SourceRepo] focused on source reads/writes. */
interface SourceBatchRepo : JpaRepository<SourceEntity, UUID> {
    fun countByBatchIdAndResolvedTrue(batchId: UUID): Long
    fun countByBatchIdAndResolvedFalse(batchId: UUID): Long
    fun countByBatchIdAndValidatedTrue(batchId: UUID): Long
    fun countByBatchIdAndResolvedFalseAndLastCheckedAtIsNotNull(batchId: UUID): Long
    fun findByBatchIdAndUserIdOrderByCreatedAtAsc(batchId: UUID, userId: UUID): List<SourceEntity>
}
