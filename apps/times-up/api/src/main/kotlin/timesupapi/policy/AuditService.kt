package timesupapi.policy

import org.springframework.data.domain.PageRequest
import org.springframework.stereotype.Service
import java.util.UUID

private const val MAX_DETAIL_CHARS = 200
private const val MAX_AUDIT_LIMIT = 100

/** Connector-action audit log: who/what, never payloads. */
@Service
class AuditService(private val repo: ConnectorAuditRepo) {
    fun record(userId: UUID, action: String, detail: String) {
        repo.save(
            ConnectorAuditEntity(
                userId = userId,
                action = action,
                detail = detail.take(MAX_DETAIL_CHARS),
            ),
        )
    }

    fun list(userId: UUID, limit: Int): List<ConnectorAuditJson> {
        val bounded = limit.coerceIn(1, MAX_AUDIT_LIMIT)
        return repo.findByUserIdOrderByCreatedAtDesc(userId, PageRequest.of(0, bounded)).map { it.toJson() }
    }
}
