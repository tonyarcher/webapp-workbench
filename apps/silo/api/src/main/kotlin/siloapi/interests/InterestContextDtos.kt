package siloapi.interests

import java.time.Instant
import java.util.UUID

data class InterestInput(
    val kind: String = "",
    val key: String = "",
    val label: String = "",
    val weight: Double = 1.0,
    val origin: String = "import",
    val enabled: Boolean = true,
)

data class SourceRefInput(
    val sourceKind: String = "",
    val sourceId: String = "",
    val url: String? = null,
    val title: String = "",
    val publishedAt: Instant? = null,
    val score: Double? = null,
    val reason: String? = null,
    val interestKey: String? = null,
)

data class InterestContextInput(
    val userId: String = "",
    val builtAt: Instant? = null,
    val interests: List<InterestInput> = emptyList(),
    val mutedKeys: List<String> = emptyList(),
    val sourceRefs: List<SourceRefInput> = emptyList(),
)

data class InterestNode(
    val kind: String,
    val key: String,
    val label: String,
    val weight: Double,
    val origin: String,
    val enabled: Boolean,
)

data class SourceRef(
    val sourceKind: String,
    val sourceId: String,
    val url: String?,
    val title: String,
    val publishedAt: Instant?,
    val score: Double?,
    val reason: String?,
    val interestKey: String?,
)

data class InterestContext(
    val userId: UUID,
    val builtAt: Instant?,
    val interests: List<InterestNode>,
    val mutedKeys: List<String>,
    val sourceRefs: List<SourceRef>,
)
