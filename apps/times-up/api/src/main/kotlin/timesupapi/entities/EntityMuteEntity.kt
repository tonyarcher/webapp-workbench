package timesupapi.entities
import jakarta.persistence.Column
import jakarta.persistence.Entity
import jakarta.persistence.Id
import jakarta.persistence.IdClass
import jakarta.persistence.Table
import java.io.Serializable
import java.time.Instant
import java.util.UUID

data class EntityMuteId(var userId: UUID = UUID(0, 0), var entityKey: String = "") : Serializable {
    companion object {
        private const val serialVersionUID: Long = 1L
    }
}

/** One reader's suppression of a dossier entity (mute or forget). */
@Entity
@IdClass(EntityMuteId::class)
@Table(name = "entity_mutes")
class EntityMuteEntity(
    @Id
    @Column(name = "user_id", nullable = false)
    var userId: UUID = UUID(0, 0),
    @Id
    @Column(name = "entity_key", nullable = false)
    var entityKey: String = "",
    var forgotten: Boolean = false,
    @Column(name = "created_at")
    var createdAt: Instant = Instant.now(),
)
