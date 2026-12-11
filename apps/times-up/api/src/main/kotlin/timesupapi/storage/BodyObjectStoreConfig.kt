package timesupapi.storage
private const val DEFAULT_OFFLOAD_AFTER_DAYS = 30
private const val DEFAULT_DB_SIZE_TRIGGER_GB = 2L
private const val DEFAULT_BACKUP_MINUTES_TRIGGER = 15L
private const val DEFAULT_PURGE_AFTER_DAYS = 365
private const val DEFAULT_EXCERPT_HEAD_CHARS = 800

/** S3/object-store knobs. Empty bucket disables every object-store tier. */
data class BodyObjectStoreConfig(
    val endpoint: String = "",
    val region: String = "us-east-1",
    val bucket: String = "",
    val prefix: String = "times-up/bodies",
    /** Private saved/board snapshots use a separate prefix in the same bucket. */
    val snapshotPrefix: String = "times-up/snapshots",
    val accessKey: String = "",
    val secretKey: String = "",
    val offloadEnabled: Boolean = false,
    val offloadAfterDays: Int = DEFAULT_OFFLOAD_AFTER_DAYS,
    /** Where full excerpts go. Separate from bodies so a purge can differ. */
    val excerptPrefix: String = "times-up/excerpts",
    val excerptOffloadEnabled: Boolean = false,
    /** Characters of the excerpt kept in Postgres for search and list previews. */
    val excerptHeadChars: Int = DEFAULT_EXCERPT_HEAD_CHARS,
    /** When true, offload waits for the DB-size or backup-duration trigger. */
    val requirePressure: Boolean = false,
    val dbSizeTriggerGb: Long = DEFAULT_DB_SIZE_TRIGGER_GB,
    val backupMinutesTrigger: Long = DEFAULT_BACKUP_MINUTES_TRIGGER,
    /** Last full-backup duration in minutes, supplied by the backup job. */
    val backupMinutes: Long = 0,
    val purgeEnabled: Boolean = false,
    val purgeAfterDays: Int = DEFAULT_PURGE_AFTER_DAYS,
    /** Full excerpts in the object store purge on this age (head stays in PG). */
    val excerptPurgeAfterDays: Int = DEFAULT_PURGE_AFTER_DAYS,
) {
    fun enabled(): Boolean = bucket.isNotBlank()

    /** Excerpts fetched before this instant are purge-aged: never (re-)offload them. */
    fun excerptCutoff(now: java.time.Instant): java.time.Instant =
        now.minus(java.time.Duration.ofDays(excerptPurgeAfterDays.toLong().coerceAtLeast(1)))

    override fun toString(): String =
        "BodyObjectStoreConfig(endpoint=$endpoint, region=$region, bucket=$bucket, prefix=$prefix, " +
            "offload=$offloadEnabled, afterDays=$offloadAfterDays, excerptOffload=$excerptOffloadEnabled, " +
            "requirePressure=$requirePressure, purge=$purgeEnabled)"
}

fun bodyObjectStoreConfigFromEnv(env: Map<String, String> = System.getenv()): BodyObjectStoreConfig =
    BodyObjectStoreConfig(
        endpoint = envText(env, "TIMES_UP_BODY_S3_ENDPOINT", envText(env, "S3_ENDPOINT", "")),
        region = envText(env, "TIMES_UP_BODY_S3_REGION", envText(env, "S3_REGION", "us-east-1")),
        bucket = envText(env, "TIMES_UP_BODY_S3_BUCKET", ""),
        prefix = envText(env, "TIMES_UP_BODY_S3_PREFIX", "times-up/bodies").trim('/'),
        snapshotPrefix = envText(env, "TIMES_UP_SNAPSHOT_S3_PREFIX", "times-up/snapshots").trim('/'),
        accessKey = envText(env, "TIMES_UP_BODY_S3_ACCESS_KEY", envText(env, "S3_ACCESS_KEY", "")),
        secretKey = envText(env, "TIMES_UP_BODY_S3_SECRET_KEY", envText(env, "S3_SECRET_KEY", "")),
        offloadEnabled = envBool(env, "TIMES_UP_BODY_OFFLOAD_ENABLED", false),
        offloadAfterDays = envInt(env, "TIMES_UP_BODY_OFFLOAD_AFTER_DAYS", DEFAULT_OFFLOAD_AFTER_DAYS),
        excerptPrefix = envText(env, "TIMES_UP_EXCERPT_S3_PREFIX", "times-up/excerpts").trim('/'),
        excerptOffloadEnabled = envBool(env, "TIMES_UP_EXCERPT_OFFLOAD_ENABLED", false),
        excerptHeadChars = envInt(env, "TIMES_UP_EXCERPT_HEAD_CHARS", DEFAULT_EXCERPT_HEAD_CHARS).coerceAtLeast(0),
        requirePressure = envBool(env, "TIMES_UP_BODY_OFFLOAD_REQUIRE_PRESSURE", false),
        dbSizeTriggerGb = envLong(env, "TIMES_UP_BODY_DB_SIZE_TRIGGER_GB", DEFAULT_DB_SIZE_TRIGGER_GB),
        backupMinutesTrigger = envLong(env, "TIMES_UP_BODY_BACKUP_MINUTES_TRIGGER", DEFAULT_BACKUP_MINUTES_TRIGGER),
        backupMinutes = envLong(env, "TIMES_UP_BACKUP_DURATION_MINUTES", 0),
        purgeEnabled = envBool(env, "TIMES_UP_BODY_PURGE_ENABLED", false),
        purgeAfterDays = envInt(env, "TIMES_UP_BODY_PURGE_AFTER_DAYS", DEFAULT_PURGE_AFTER_DAYS),
        excerptPurgeAfterDays = envInt(env, "TIMES_UP_EXCERPT_PURGE_AFTER_DAYS", DEFAULT_PURGE_AFTER_DAYS),
    )

private fun envValue(env: Map<String, String>, key: String): String? = env[key] ?: env[key.replace("TIMES_UP_", "RSS_")]

private fun envText(env: Map<String, String>, key: String, default: String = ""): String =
    (envValue(env, key) ?: default).trim()

private fun envInt(env: Map<String, String>, key: String, default: Int): Int =
    envValue(env, key)?.trim()?.toIntOrNull() ?: default

private fun envLong(env: Map<String, String>, key: String, default: Long): Long =
    envValue(env, key)?.trim()?.toLongOrNull() ?: default

private fun envBool(env: Map<String, String>, key: String, default: Boolean): Boolean {
    val raw = envValue(env, key)?.trim()?.lowercase() ?: return default
    return raw == "1" || raw == "true" || raw == "yes"
}
