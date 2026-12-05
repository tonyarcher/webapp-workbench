package timesupapi.push
import org.springframework.data.jpa.repository.JpaRepository
import org.springframework.data.jpa.repository.Query
import java.util.UUID

interface PushSubscriptionRepo : JpaRepository<PushSubscriptionEntity, UUID> {
    fun findByUserId(userId: UUID): List<PushSubscriptionEntity>

    fun findByUserIdAndEndpoint(userId: UUID, endpoint: String): PushSubscriptionEntity?

    @Query("select distinct s.userId from PushSubscriptionEntity s")
    fun distinctUserIds(): List<UUID>
}

interface PushAlertStateRepo : JpaRepository<PushAlertStateEntity, UUID> {
    fun findByUserId(userId: UUID): List<PushAlertStateEntity>

    fun findByUserIdAndAlertId(userId: UUID, alertId: UUID): PushAlertStateEntity?
}

interface PushClusterStateRepo : JpaRepository<PushClusterStateEntity, UUID> {
    fun findByUserId(userId: UUID): List<PushClusterStateEntity>

    fun findByUserIdAndClusterId(userId: UUID, clusterId: String): PushClusterStateEntity?
}
