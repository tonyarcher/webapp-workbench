package timesupapi.connectors
import java.time.Instant

/** What a user sees in the source-info view. */
data class SourceInfo(
    val feedId: String,
    val connectorId: String?,
    val connectorVersion: String?,
    val sourceKind: String,
    val lastRunAt: Instant?,
    val lastError: String?,
    val nextAttemptAt: Instant? = null,
    val consecutiveFailures: Int = 0,
    val capabilities: ConnectorCapabilities,
)
