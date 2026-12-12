package eightballapi.persist

import jakarta.persistence.Column
import jakarta.persistence.Entity
import jakarta.persistence.Id
import jakarta.persistence.Table
import java.time.Instant
import java.util.UUID

/**
 * One user's synced Eightball settings document, stored verbatim as JSON.
 * The user id is the primary key (one settings document per user), mirroring
 * the credential-vault shape: no surrogate id, no generated value.
 */
@Entity
@Table(name = "user_settings")
class UserSettingsEntity(
    @Id
    @Column(name = "user_id")
    var userId: UUID? = null,
    @Column(name = "settings_json", nullable = false)
    var settingsJson: String = "",
    @Column(name = "updated_at", nullable = false)
    var updatedAt: Instant = Instant.now(),
)
