package timesupapi.storage

/** Dry-run outcome for one prune action. Candidates may be page-bounded. */
data class PrunePreviewJson(
    val action: String,
    val candidates: Long,
    val estBytes: Long = 0,
    val truncated: Boolean = false,
    val sampleKeys: List<String> = emptyList(),
)

/** Applied outcome for one prune action (bounded batch). */
data class PruneApplyJson(val action: String, val applied: Long, val detail: String = "")
