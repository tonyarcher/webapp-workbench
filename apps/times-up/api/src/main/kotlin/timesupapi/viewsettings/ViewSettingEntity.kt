package timesupapi.viewsettings

import jakarta.persistence.Column
import jakarta.persistence.Entity
import jakarta.persistence.Id
import jakarta.persistence.IdClass
import jakarta.persistence.Table
import org.hibernate.annotations.JdbcTypeCode
import org.hibernate.type.SqlTypes
import java.io.Serializable
import java.time.Instant
import java.util.UUID

data class ViewSettingId(var userId: UUID = UUID(0, 0), var viewKind: String = "", var viewId: String = "") :
    Serializable {
    companion object {
        private const val serialVersionUID: Long = 1
    }
}

/** One optional settings row for a view. A missing row means defaults. */
@Entity
@Table(name = "view_settings")
@IdClass(ViewSettingId::class)
class ViewSettingEntity(
    @Id @Column(name = "user_id")
    var userId: UUID = UUID(0, 0),
    @Id @Column(name = "view_kind")
    var viewKind: String = "",
    @Id @Column(name = "view_id")
    var viewId: String = "",
    @JdbcTypeCode(SqlTypes.JSON)
    @Column(columnDefinition = "jsonb")
    var settings: MutableMap<String, Any?> = mutableMapOf(),
    var version: Long = 1,
    @Column(name = "updated_at")
    var updatedAt: Instant = Instant.now(),
)
