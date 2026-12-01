package timesupapi.settings
import jakarta.persistence.Column
import jakarta.persistence.Entity
import jakarta.persistence.GeneratedValue
import jakarta.persistence.GenerationType
import jakarta.persistence.Id
import jakarta.persistence.Table
import java.time.Instant
import java.util.UUID

@Entity
@Table(name = "user_settings")
class UserSettingEntity(
    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    var id: UUID? = null,
    @Column(name = "user_id", nullable = false)
    var userId: UUID = UUID(0, 0),
    @Column(name = "setting_key", nullable = false)
    var settingKey: String = "",
    @Column(name = "value", nullable = false)
    var value: String = "{}",
    @Column(name = "updated_at", nullable = false)
    var updatedAt: Instant = Instant.now(),
)
