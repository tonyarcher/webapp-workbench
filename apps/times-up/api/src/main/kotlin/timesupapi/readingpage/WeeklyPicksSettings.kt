package timesupapi.readingpage

import jakarta.persistence.Column
import jakarta.persistence.Entity
import jakarta.persistence.GeneratedValue
import jakarta.persistence.GenerationType
import jakarta.persistence.Id
import jakarta.persistence.Table
import org.springframework.data.jpa.repository.JpaRepository
import java.time.Instant
import java.util.UUID

/** Per-user auto weekly-picks configuration. The rendered page itself lives
 *  in published_pages (same slug/token serve path as manual reading pages);
 *  this row only remembers the slug, the opt-in, and the next rebuild time. */
@Entity
@Table(name = "weekly_picks_settings")
class WeeklyPicksSettingsEntity(
    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    var id: UUID? = null,
    @Column(name = "user_id", nullable = false, unique = true)
    var userId: UUID = UUID(0, 0),
    @Column(nullable = false, unique = true)
    var slug: String = "",
    var enabled: Boolean = false,
    @Column(name = "next_build_at")
    var nextBuildAt: Instant? = null,
)

interface WeeklyPicksSettingsRepo : JpaRepository<WeeklyPicksSettingsEntity, UUID> {
    fun findByUserId(userId: UUID): WeeklyPicksSettingsEntity?
    fun findByEnabledTrueAndNextBuildAtLessThanEqual(now: Instant): List<WeeklyPicksSettingsEntity>
}
