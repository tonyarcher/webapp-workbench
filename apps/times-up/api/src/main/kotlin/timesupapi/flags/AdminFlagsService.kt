package timesupapi.flags

import org.springframework.http.HttpStatus
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import timesupapi.platform.ApiException
import timesupapi.policy.AuditService
import timesupapi.policy.ConnectorAuditRepo
import java.security.MessageDigest
import java.time.Clock
import java.time.Duration
import java.time.Instant
import java.util.UUID

private const val TOKEN_BUCKET_SECONDS = 900L
private const val TOKEN_CHARS = 32

enum class SettingKind { BOOL, INT }

data class SettingSpec(
    val key: String,
    val description: String,
    val kind: SettingKind,
    val envName: String,
    val envDefault: () -> String,
    val minValue: Int? = null,
    val maxValue: Int? = null,
    val hotReloadable: Boolean,
)

private val SECRET_SHAPED = Regex("(?i)password|secret|token|credential|api[_-]?key|private[_-]?key")

/** Registry guard: credential-shaped keys can never be registered or edited here. */
internal fun requireRegistrable(key: String) {
    if (SECRET_SHAPED.containsMatchIn(key)) {
        throw ApiException(HttpStatus.BAD_REQUEST, "secret-shaped settings are not registrable")
    }
}

private fun envBoolValue(name: String, default: Boolean): String {
    val raw = System.getenv(name)
    val value = raw?.trim()?.lowercase() == "true" || (raw == null && default)
    return value.toString()
}

private fun envIntValue(name: String, default: Int): String =
    ((System.getenv(name)?.trim()?.toIntOrNull() ?: default).coerceAtLeast(0)).toString()

internal val SETTING_SPECS: List<SettingSpec> = listOf(
    SettingSpec(
        "interests.importEnabled",
        "Allow interest imports",
        SettingKind.BOOL,
        "INTERESTS_IMPORT_ENABLED",
        { envBoolValue("INTERESTS_IMPORT_ENABLED", true) },
        hotReloadable = true,
    ),
    SettingSpec(
        "interests.resolutionEnabled",
        "Allow source resolution",
        SettingKind.BOOL,
        "INTERESTS_RESOLUTION_ENABLED",
        { envBoolValue("INTERESTS_RESOLUTION_ENABLED", true) },
        hotReloadable = true,
    ),
    SettingSpec(
        "interests.sensorsEnabled",
        "Allow topic sensors",
        SettingKind.BOOL,
        "INTERESTS_SENSORS_ENABLED",
        { envBoolValue("INTERESTS_SENSORS_ENABLED", true) },
        hotReloadable = true,
    ),
    SettingSpec(
        "interests.promotionEnabled",
        "Allow promotion lane builds",
        SettingKind.BOOL,
        "INTERESTS_PROMOTION_ENABLED",
        { envBoolValue("INTERESTS_PROMOTION_ENABLED", true) },
        hotReloadable = true,
    ),
    SettingSpec(
        "interests.decayEnabled",
        "Allow scheduled interest weight decay",
        SettingKind.BOOL,
        "INTERESTS_DECAY_ENABLED",
        { envBoolValue("INTERESTS_DECAY_ENABLED", true) },
        hotReloadable = true,
    ),
    SettingSpec(
        "interests.maxImportsPerDay",
        "Import batches per user per day (0 = unlimited)",
        SettingKind.INT,
        "INTERESTS_MAX_IMPORTS_PER_DAY",
        { envIntValue("INTERESTS_MAX_IMPORTS_PER_DAY", 20) },
        minValue = 0,
        maxValue = 1_000,
        hotReloadable = true,
    ),
    SettingSpec(
        "interests.maxImportanceCallsPerDay",
        "Jev importance calls per user per day (0 = unlimited)",
        SettingKind.INT,
        "INTERESTS_MAX_IMPORTANCE_CALLS_PER_DAY",
        { envIntValue("INTERESTS_MAX_IMPORTANCE_CALLS_PER_DAY", 500) },
        minValue = 0,
        maxValue = 100_000,
        hotReloadable = true,
    ),
    SettingSpec(
        "audit.retentionDays",
        "Days connector audit rows are kept before pruning",
        SettingKind.INT,
        "TIMES_UP_AUDIT_RETENTION_DAYS",
        { envIntValue("TIMES_UP_AUDIT_RETENTION_DAYS", 180) },
        minValue = 1,
        maxValue = 3_650,
        hotReloadable = true,
    ),
    SettingSpec(
        "storage.purgeAfterDays",
        "Delete cold bodies/excerpts older than this (staged)",
        SettingKind.INT,
        "TIMES_UP_BODY_PURGE_AFTER_DAYS",
        { envIntValue("TIMES_UP_BODY_PURGE_AFTER_DAYS", 365) },
        minValue = 1,
        maxValue = 3_650,
        hotReloadable = false,
    ),
    SettingSpec(
        "storage.offloadAfterDays",
        "Offload bodies older than this many days (staged; 0 = all)",
        SettingKind.INT,
        "TIMES_UP_BODY_OFFLOAD_AFTER_DAYS",
        { envIntValue("TIMES_UP_BODY_OFFLOAD_AFTER_DAYS", 30) },
        minValue = 0,
        maxValue = 3_650,
        hotReloadable = false,
    ),
    SettingSpec(
        "storage.dbSizeTriggerGb",
        "Database size (GB) that triggers offload pressure (staged)",
        SettingKind.INT,
        "TIMES_UP_BODY_DB_SIZE_TRIGGER_GB",
        { envIntValue("TIMES_UP_BODY_DB_SIZE_TRIGGER_GB", 2) },
        minValue = 0,
        maxValue = 1_024,
        hotReloadable = false,
    ),
    SettingSpec(
        "storage.excerptHeadChars",
        "Excerpt head characters kept in Postgres (staged)",
        SettingKind.INT,
        "TIMES_UP_EXCERPT_HEAD_CHARS",
        { envIntValue("TIMES_UP_EXCERPT_HEAD_CHARS", 800) },
        minValue = 100,
        maxValue = 10_000,
        hotReloadable = false,
    ),
)

data class SettingJson(
    val key: String,
    val description: String,
    val kind: String,
    val currentValue: String,
    val source: String,
    val envName: String,
    val minValue: Int?,
    val maxValue: Int?,
    val hotReloadable: Boolean,
    val stagedValue: String?,
)

data class SettingPreviewJson(
    val key: String,
    val value: String,
    val effect: String,
    val dryRunCount: Long?,
    val confirmToken: String,
)

/**
 * Q11 flags/thresholds panel: registry-guarded operator settings with
 * bounds enforced server-side, dry previews, audited apply/revert.
 * Hot settings consult the override store on every read; restart-required
 * settings are staged only and applied by setting the env var at next deploy.
 */
@Service
class AdminFlagsService(
    private val store: OperatorSettingStore,
    private val auditRows: ConnectorAuditRepo,
    private val audit: AuditService,
) {
    internal var clock: Clock = Clock.systemUTC()

    init {
        SETTING_SPECS.forEach { requireRegistrable(it.key) }
    }

    fun list(): List<SettingJson> = SETTING_SPECS.map { spec -> toJson(spec, store.override(spec.key)) }

    fun preview(key: String, rawValue: String?): SettingPreviewJson {
        val spec = specOf(key)
        val value = validatedValue(spec, rawValue)
        val dryRun = dryRunCount(spec, value)
        return SettingPreviewJson(key, value, effectFor(spec, value, dryRun), dryRun, confirmToken(spec, value))
    }

    @Transactional
    fun apply(userId: UUID, key: String, rawValue: String?, token: String?): SettingJson {
        val spec = specOf(key)
        val value = validatedValue(spec, rawValue)
        if (token == null || token != confirmToken(spec, value)) {
            throw ApiException(HttpStatus.BAD_REQUEST, "confirmation token mismatch")
        }
        val before = store.override(key) ?: spec.envDefault()
        store.saveOverride(key, value, userId)
        audit.record(userId, "admin.flags.set", "key=$key $before->$value")
        return toJson(spec, value)
    }

    @Transactional
    fun revert(userId: UUID, key: String): SettingJson {
        val spec = specOf(key)
        val before = store.override(key)
            ?: throw ApiException(HttpStatus.BAD_REQUEST, "no override to revert")
        store.deleteOverride(key)
        audit.record(userId, "admin.flags.revert", "key=$key $before->" + spec.envDefault())
        return toJson(spec, null)
    }

    private fun dryRunCount(spec: SettingSpec, value: String): Long? {
        if (spec.key != "audit.retentionDays") return null
        val days = value.toLongOrNull() ?: return null
        val cutoff = clock.instant().minus(Duration.ofDays(days))
        return auditRows.countByCreatedAtBefore(cutoff)
    }

    private fun effectFor(spec: SettingSpec, value: String, dryRun: Long?): String = when {
        !spec.hotReloadable -> {
            "Staged only: set " + spec.envName + "=" + value +
                " in deploy/.env at next deploy; no effect until restart."
        }

        spec.key == "audit.retentionDays" -> {
            "Applies immediately. The daily prune will delete " + (dryRun ?: 0L) +
                " existing audit rows older than " + value + " days at its next run."
        }

        else -> "Applies immediately, no restart needed."
    }

    private fun confirmToken(spec: SettingSpec, value: String): String {
        val bucket = clock.instant().epochSecond / TOKEN_BUCKET_SECONDS
        val material = listOf(spec.key, value, bucket.toString()).joinToString("|")
        val digest = MessageDigest.getInstance("SHA-256").digest(material.toByteArray(Charsets.UTF_8))
        return digest.joinToString("") { "%02x".format(it) }.take(TOKEN_CHARS)
    }
}

private fun specOf(key: String): SettingSpec = SETTING_SPECS.firstOrNull { it.key == key }
    ?: throw ApiException(HttpStatus.NOT_FOUND, "unknown setting")

private fun badRequest(message: String): Nothing = throw ApiException(HttpStatus.BAD_REQUEST, message)

private fun validatedValue(spec: SettingSpec, raw: String?): String {
    val value = raw?.trim().orEmpty()
    if (value.isEmpty()) badRequest("value is required")
    return when (spec.kind) {
        SettingKind.BOOL -> {
            val normalized = value.lowercase()
            if (normalized != "true" && normalized != "false") badRequest("value must be true or false")
            normalized
        }

        SettingKind.INT -> {
            val parsed = value.toIntOrNull() ?: badRequest("value must be an integer")
            val min = spec.minValue ?: Int.MIN_VALUE
            val max = spec.maxValue ?: Int.MAX_VALUE
            if (parsed !in min..max) badRequest("value out of range $min..$max")
            parsed.toString()
        }
    }
}

private fun toJson(spec: SettingSpec, override: String?): SettingJson = SettingJson(
    key = spec.key,
    description = spec.description,
    kind = spec.kind.name.lowercase(),
    currentValue = if (spec.hotReloadable) (override ?: spec.envDefault()) else spec.envDefault(),
    source = when {
        !spec.hotReloadable && override != null -> "staged"
        override != null -> "override"
        else -> "env"
    },
    envName = spec.envName,
    minValue = spec.minValue,
    maxValue = spec.maxValue,
    hotReloadable = spec.hotReloadable,
    stagedValue = if (spec.hotReloadable) null else override,
)
