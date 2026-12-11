package timesupapi.interests

import org.springframework.stereotype.Service
import java.time.Instant
import java.util.UUID

private const val DEFAULT_MAX_IMPORTS_PER_DAY = 20
private const val DEFAULT_MAX_IMPORTANCE_CALLS_PER_DAY = 500

data class InterestFlags(
    val importEnabled: Boolean,
    val resolutionEnabled: Boolean,
    val sensorsEnabled: Boolean,
    val promotionEnabled: Boolean,
    val decayEnabled: Boolean = true,
    /** R18 numeric budgets; 0 means unlimited. */
    val maxImportsPerDay: Int = DEFAULT_MAX_IMPORTS_PER_DAY,
    val maxImportanceCallsPerDay: Int = DEFAULT_MAX_IMPORTANCE_CALLS_PER_DAY,
)

@Service
class InterestFlagsService {
    fun flags(): InterestFlags = InterestFlags(
        importEnabled = env("INTERESTS_IMPORT_ENABLED", true),
        resolutionEnabled = env("INTERESTS_RESOLUTION_ENABLED", true),
        sensorsEnabled = env("INTERESTS_SENSORS_ENABLED", true),
        promotionEnabled = env("INTERESTS_PROMOTION_ENABLED", true),
        decayEnabled = env("INTERESTS_DECAY_ENABLED", true),
        maxImportsPerDay = envInt("INTERESTS_MAX_IMPORTS_PER_DAY", DEFAULT_MAX_IMPORTS_PER_DAY),
        maxImportanceCallsPerDay = envInt(
            "INTERESTS_MAX_IMPORTANCE_CALLS_PER_DAY",
            DEFAULT_MAX_IMPORTANCE_CALLS_PER_DAY,
        ),
    )

    private fun envInt(name: String, default: Int): Int =
        (System.getenv(name)?.trim()?.toIntOrNull() ?: default).coerceAtLeast(0)

    private fun env(name: String, default: Boolean): Boolean =
        System.getenv(name)?.trim()?.lowercase() == "true" || (System.getenv(name) == null && default)
}
