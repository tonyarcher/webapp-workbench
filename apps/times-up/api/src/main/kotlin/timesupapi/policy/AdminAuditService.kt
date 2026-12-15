package timesupapi.policy

import com.fasterxml.jackson.databind.ObjectMapper
import org.springframework.http.HttpStatus
import org.springframework.stereotype.Service
import timesupapi.platform.ApiException
import timesupapi.usage.FeatureUsageRepo
import java.time.Clock
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset
import java.util.UUID

private const val DEFAULT_TIMELINE_LIMIT = 50
private const val MAX_TIMELINE_LIMIT = 200
private const val EXPORT_LIMIT = 1_000
private const val USAGE_WINDOW_DAYS = 29L
private const val NIGHT_FIRST_HOUR = 0
private const val NIGHT_LAST_HOUR = 5
private const val MORNING_FIRST_HOUR = 6
private const val MORNING_LAST_HOUR = 11
private const val AFTERNOON_FIRST_HOUR = 12
private const val AFTERNOON_LAST_HOUR = 17
private const val EVENING_FIRST_HOUR = 18
private const val EVENING_LAST_HOUR = 23

data class AuditTimelineRowJson(
    val id: String,
    val actor: String,
    val action: String,
    val detail: String,
    val createdAt: Long,
)

data class AuditTimelineJson(val rows: List<AuditTimelineRowJson>, val retentionDays: Long)

data class AuditExportJson(val format: String, val content: String)

data class CountByKeyJson(val key: String, val count: Long)

data class AdminAccessJson(
    val windowDays: Int,
    val authRejections: List<CountByKeyJson>,
    val httpByStatusClass: List<CountByKeyJson>,
    val adminByStatusClass: List<CountByKeyJson>,
    val httpLatencyBuckets: List<CountByKeyJson>,
    val auditRetentionDays: Long,
    val userApiAuthNote: String,
)

/**
 * Q10 access and audit viewer over the existing connector_audit table and
 * aggregate http/auth counters. Admin-gated, read-only except that viewing
 * records one admin.audit.view line. Sign-in/lockout aggregates live in
 * user-api and are reported as not exposed here, never fabricated.
 */
@Service
class AdminAuditService(
    private val repo: ConnectorAuditRepo,
    private val audit: AuditService,
    private val usage: FeatureUsageRepo,
    private val pruner: AuditPruner,
    private val mapper: ObjectMapper,
) {
    internal var clock: Clock = Clock.systemUTC()

    fun timeline(
        viewerId: UUID,
        limit: Int?,
        actionPrefix: String?,
        actor: String?,
        dayPart: String?,
    ): AuditTimelineJson {
        val rows = fetchRows(limit ?: DEFAULT_TIMELINE_LIMIT, MAX_TIMELINE_LIMIT, actionPrefix, actor, dayPart)
        audit.record(viewerId, "admin.audit.view", "rows=" + rows.size)
        return AuditTimelineJson(rows.map { it.toRowJson() }, pruner.retentionDays)
    }

    fun export(
        viewerId: UUID,
        format: String?,
        actionPrefix: String?,
        actor: String?,
        dayPart: String?,
    ): AuditExportJson {
        val fmt = (format ?: "json").lowercase()
        if (fmt != "json" && fmt != "text") {
            throw ApiException(HttpStatus.BAD_REQUEST, "format must be json or text")
        }
        val rows = fetchRows(EXPORT_LIMIT, EXPORT_LIMIT, actionPrefix, actor, dayPart).map { it.toRowJson() }
        audit.record(viewerId, "admin.audit.export", "rows=" + rows.size + " format=" + fmt)
        val content = if (fmt == "json") {
            mapper.writeValueAsString(rows)
        } else {
            rows.joinToString("\n") { row ->
                Instant.ofEpochMilli(row.createdAt).toString() + " " + row.actor + " " + row.action + " " + row.detail
            }
        }
        return AuditExportJson(fmt, content)
    }

    fun access(): AdminAccessJson {
        val today = LocalDate.now(clock.withZone(ZoneOffset.UTC))
        val totals = usageTotals(today)
        return AdminAccessJson(
            windowDays = (USAGE_WINDOW_DAYS + 1).toInt(),
            authRejections = byPrefix(totals, "auth.reject."),
            httpByStatusClass = byPrefix(totals, "http.req."),
            adminByStatusClass = adminByStatus(totals),
            httpLatencyBuckets = byPrefix(totals, "http.latency."),
            auditRetentionDays = pruner.retentionDays,
            userApiAuthNote = "Sign-in success/failure, lockouts, and session revocations are " +
                "recorded in user-api; no aggregate endpoint exists yet.",
        )
    }

    private fun fetchRows(
        limit: Int,
        maxLimit: Int,
        actionPrefix: String?,
        actor: String?,
        dayPart: String?,
    ): List<ConnectorAuditEntity> {
        val bounded = limit.coerceIn(1, maxLimit)
        val actorId = parseActor(actor)
        val hours = dayPartRange(dayPart)
        return repo.findTimeline(actorId, actionPrefix, hours?.first, hours?.second, bounded)
    }

    private fun usageTotals(today: LocalDate): Map<String, Long> {
        val from = today.minusDays(USAGE_WINDOW_DAYS)
        return usage.findByDayBetweenOrderByDayAscFeatureAsc(from, today)
            .filter { it.feature.startsWith("http.") || it.feature.startsWith("auth.reject.") }
            .groupingBy { it.feature }
            .fold(0L) { acc, row -> acc + row.count }
    }

    private fun byPrefix(totals: Map<String, Long>, prefix: String): List<CountByKeyJson> = totals
        .filterKeys { it.startsWith(prefix) }
        .entries
        .sortedBy { it.key }
        .map { CountByKeyJson(it.key.removePrefix(prefix), it.value) }

    private fun adminByStatus(totals: Map<String, Long>): List<CountByKeyJson> = totals
        .filterKeys { it.startsWith("http.route.admin.") }
        .entries
        .groupingBy { it.key.substringAfterLast(".") }
        .fold(0L) { acc, entry -> acc + entry.value }
        .entries
        .sortedBy { it.key }
        .map { CountByKeyJson(it.key, it.value) }
}

private fun ConnectorAuditEntity.toRowJson(): AuditTimelineRowJson = AuditTimelineRowJson(
    id = id?.toString().orEmpty(),
    actor = userId.toString(),
    action = action,
    detail = detail,
    createdAt = createdAt.toEpochMilli(),
)

private fun parseActor(actor: String?): String? {
    val trimmed = actor?.trim()?.takeIf { it.isNotEmpty() } ?: return null
    return try {
        UUID.fromString(trimmed).toString()
    } catch (_: IllegalArgumentException) {
        throw ApiException(HttpStatus.BAD_REQUEST, "actor must be a user id")
    }
}

/** UTC hour ranges by day-part name. */
internal fun dayPartRange(dayPart: String?): Pair<Int, Int>? {
    val normalized = dayPart?.trim()?.lowercase()?.takeIf { it.isNotEmpty() } ?: return null
    return when (normalized) {
        "night" -> NIGHT_FIRST_HOUR to NIGHT_LAST_HOUR
        "morning" -> MORNING_FIRST_HOUR to MORNING_LAST_HOUR
        "afternoon" -> AFTERNOON_FIRST_HOUR to AFTERNOON_LAST_HOUR
        "evening" -> EVENING_FIRST_HOUR to EVENING_LAST_HOUR
        else -> throw ApiException(HttpStatus.BAD_REQUEST, "unknown dayPart")
    }
}
