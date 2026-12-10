package timesupapi.websub

import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import java.time.Duration
import java.time.Instant
import java.util.UUID

/** Lifecycle of one hub subscription: discover, verify, renew before expiry. */
@Service
class WebsubService(private val rows: WebsubRepo) {
    fun findRow(feedId: UUID): WebsubEntity? = rows.findById(feedId).orElse(null)

    fun needsSubscribe(row: WebsubEntity, now: Instant): Boolean {
        if (row.status == DISCOVERED) return true
        // A fresh pending row is awaiting hub verification; re-subscribing every tick
        // would reset the hub's challenge. Only retry once the wait goes stale.
        if (row.status == PENDING) return row.updatedAt.isBefore(now.minus(PENDING_TIMEOUT))
        if (row.status != ACTIVE) return false
        val lease = row.leaseExpiresAt ?: return true
        return !lease.isAfter(now.plus(RENEW_MARGIN))
    }

    fun verifiedSubscribe(row: WebsubEntity, leaseSeconds: Long?, now: Instant): WebsubEntity {
        row.status = ACTIVE
        row.leaseExpiresAt = now.plusSeconds(clampLease(leaseSeconds))
        row.updatedAt = now
        return rows.save(row)
    }

    /** Conditional pending write; the @Modifying query needs this transaction boundary (scheduler has none). */
    @Transactional
    fun markPendingIfNotActive(feedId: UUID, now: Instant): Int = rows.markPendingIfNotActive(feedId, now)

    fun verifiedUnsubscribe(row: WebsubEntity) {
        rows.delete(row)
    }

    fun statusFor(feedId: UUID): WebsubStatusJson {
        val row = findRow(feedId)
        if (row == null) return WebsubStatusJson(feedId.toString(), POLLING, null, null)
        return WebsubStatusJson(
            feedId.toString(),
            row.status,
            row.hubUrl,
            row.leaseExpiresAt?.toEpochMilli(),
        )
    }

    fun activeFeedIds(now: Instant): Set<UUID> = rows.findAll()
        .filter { it.status == ACTIVE && it.leaseExpiresAt?.isAfter(now) == true }
        .map { it.feedId }
        .toSet()

    fun dueRows(now: Instant, limit: Int = DUE_BATCH): List<WebsubEntity> = rows.findAll()
        .filter { needsSubscribe(it, now) }
        .take(limit)

    companion object {
        const val DISCOVERED = "discovered"
        const val PENDING = "pending"
        const val ACTIVE = "active"
        const val POLLING = "polling"
        const val LEASE_MIN_SECONDS = 60L
        const val LEASE_DEFAULT_SECONDS = 86_400L
        const val LEASE_MAX_SECONDS = 2_678_400L
        const val DUE_BATCH = 25
        val RENEW_MARGIN: Duration = Duration.ofDays(1)
        val PENDING_TIMEOUT: Duration = Duration.ofMinutes(10)
    }
}

private fun clampLease(leaseSeconds: Long?): Long {
    val lease = leaseSeconds ?: WebsubService.LEASE_DEFAULT_SECONDS
    return lease.coerceIn(WebsubService.LEASE_MIN_SECONDS, WebsubService.LEASE_MAX_SECONDS)
}
