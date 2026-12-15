package timesupapi.interests

import org.springframework.stereotype.Service
import timesupapi.flags.OperatorSettingStore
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
class InterestFlagsService(private val overrides: OperatorSettingStore? = null) {
    fun flags(): InterestFlags = InterestFlags(
        importEnabled = envBool("interests.importEnabled", "INTERESTS_IMPORT_ENABLED", true),
        resolutionEnabled = envBool("interests.resolutionEnabled", "INTERESTS_RESOLUTION_ENABLED", true),
        sensorsEnabled = envBool("interests.sensorsEnabled", "INTERESTS_SENSORS_ENABLED", true),
        promotionEnabled = envBool("interests.promotionEnabled", "INTERESTS_PROMOTION_ENABLED", true),
        decayEnabled = envBool("interests.decayEnabled", "INTERESTS_DECAY_ENABLED", true),
        maxImportsPerDay = envInt(
            "interests.maxImportsPerDay",
            "INTERESTS_MAX_IMPORTS_PER_DAY",
            DEFAULT_MAX_IMPORTS_PER_DAY,
        ),
        maxImportanceCallsPerDay = envInt(
            "interests.maxImportanceCallsPerDay",
            "INTERESTS_MAX_IMPORTANCE_CALLS_PER_DAY",
            DEFAULT_MAX_IMPORTANCE_CALLS_PER_DAY,
        ),
    )

    private fun envInt(key: String, name: String, default: Int): Int {
        overrides?.override(key)?.let { return it.trim().toIntOrNull()?.coerceAtLeast(0) ?: default }
        return (System.getenv(name)?.trim()?.toIntOrNull() ?: default).coerceAtLeast(0)
    }

    private fun envBool(key: String, name: String, default: Boolean): Boolean {
        overrides?.override(key)?.let { return it.trim().lowercase() == "true" }
        return System.getenv(name)?.trim()?.lowercase() == "true" || (System.getenv(name) == null && default)
    }
}
