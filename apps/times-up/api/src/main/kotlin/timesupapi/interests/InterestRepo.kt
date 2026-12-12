package timesupapi.interests

import org.springframework.data.jpa.repository.JpaRepository
import org.springframework.data.jpa.repository.Query
import org.springframework.data.repository.query.Param
import java.util.UUID

interface InterestRepo : JpaRepository<InterestEntity, UUID> {
    fun findByUserIdOrderByWeightDesc(userId: UUID): List<InterestEntity>
    fun findByUserIdAndKindAndKey(userId: UUID, kind: String, key: String): InterestEntity?
    fun findByUserIdAndEnabled(userId: UUID, enabled: Boolean): List<InterestEntity>

    @Query("select distinct i.userId from InterestEntity i where i.kind = :kind and i.enabled = true")
    fun findUserIdsWithEnabledKind(@Param("kind") kind: String): List<UUID>

    @Query("select distinct i.userId from InterestEntity i where i.enabled = true")
    fun findUserIdsWithEnabled(): List<UUID>
}
