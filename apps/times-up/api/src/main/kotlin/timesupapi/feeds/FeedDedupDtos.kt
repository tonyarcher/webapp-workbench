package timesupapi.feeds

data class FeedDuplicateGroupJson(val normalizedUrl: String, val reason: String, val feeds: List<FeedDedupFeedJson>)

data class FeedDedupFeedJson(
    val id: String,
    val title: String,
    val xmlUrl: String,
    val siteUrl: String?,
    val folderIds: List<String>,
    val unreadCount: Int,
)

data class FeedDuplicatesJson(val groups: List<FeedDuplicateGroupJson>)

data class FeedMergeBody(val survivorId: String?, val duplicateIds: List<String>?)

data class FeedMergeJson(
    val survivorId: String,
    val mergedIds: List<String>,
    val movedFolders: Int,
    val remappedStates: Int,
)
