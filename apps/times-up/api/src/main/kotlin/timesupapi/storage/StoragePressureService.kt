package timesupapi.storage
import org.springframework.stereotype.Component
import timesupapi.storage.ArticleBodyRepo
/** Reads the live database size and exposes the offload trigger decision. */
@Component
class StoragePressureService(
    private val bodies: ArticleBodyRepo,
    private val config: BodyObjectStoreConfig,
    private val observations: BackupObservationRepo? = null,
) {
    /** A failed size probe is a 0-byte reading: never trigger from bad telemetry. */
    fun snapshot(): StoragePressure = storagePressure(
        databaseBytes = runCatching { bodies.databaseSizeBytes() }.getOrDefault(0L),
        // Q6: the latest operator-attested observation wins over the env value.
        backupMinutes = observations?.findFirstByOrderByRecordedAtDesc()?.orElse(null)?.durationMinutes?.toLong()
            ?: config.backupMinutes,
        config = config,
    )

    fun offloadAllowed(): Boolean = !config.requirePressure || snapshot().triggered
}
