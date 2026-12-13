package eightballapi.persist

import jakarta.persistence.Column
import jakarta.persistence.Entity
import jakarta.persistence.GeneratedValue
import jakarta.persistence.GenerationType
import jakarta.persistence.Id
import jakarta.persistence.Table
import java.time.Instant
import java.util.UUID

@Entity
@Table(name = "users")
class UserEntity(
    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    var id: UUID? = null,
    var label: String = "local",
    @Column(name = "created_at")
    var createdAt: Instant = Instant.now(),
    var subject: String = "",
    var username: String? = null,
    @Column(name = "last_seen_at")
    var lastSeenAt: Instant? = null,
)
