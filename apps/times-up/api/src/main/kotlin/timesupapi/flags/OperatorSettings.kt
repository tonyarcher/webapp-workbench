package timesupapi.flags

import jakarta.persistence.Column
import jakarta.persistence.Entity
import jakarta.persistence.Id
import jakarta.persistence.Table
import org.springframework.data.jpa.repository.JpaRepository
import org.springframework.stereotype.Service
import java.time.Instant
import java.util.UUID

/**
 * One operator override row. updated_by is a user-api subject id (different
 * database), so no FK by design — same exception as connector_audit.user_id.
 */
@Entity
@Table(name = "operator_settings")
class OperatorSettingEntity(
    @Id
    @Column(name = "setting_key", nullable = false)
    var settingKey: String = "",
    @Column(nullable = false, columnDefinition = "TEXT")
    var value: String = "",
    @Column(name = "updated_by", nullable = false)
    var updatedBy: UUID = UUID(0, 0),
    @Column(name = "updated_at", nullable = false)
    var updatedAt: Instant = Instant.now(),
)

interface OperatorSettingRepo : JpaRepository<OperatorSettingEntity, String>

/** Read-side seam consulted by hot settings (interest flags, audit retention). */
@Service
class OperatorSettingStore(private val repo: OperatorSettingRepo) {
    fun override(key: String): String? = repo.findById(key).orElse(null)?.value

    fun saveOverride(key: String, value: String, userId: UUID) {
        repo.save(
            OperatorSettingEntity(settingKey = key, value = value, updatedBy = userId, updatedAt = Instant.now()),
        )
    }

    fun deleteOverride(key: String) {
        if (repo.existsById(key)) repo.deleteById(key)
    }
}
