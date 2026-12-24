package timesupapi.articles

/** Aggregate home request: one call replaces the per-folder fan-out. */
data class HomeRequest(
    val mode: String? = null,
    val perFolder: Int? = null,
    val candidateLimit: Int? = null,
    val unreadOnly: Boolean? = null,
    val since: Long? = null,
    val excludedFolderIds: List<String>? = null,
    val wordMap: Map<String, Double>? = null,
    val strictness: Double? = null,
    val strictnessByFolder: Map<String, Double>? = null,
    val interestingFirst: Boolean? = null,
)

/** One folder's reduced section. [matched] is the unread Interesting count in the candidate window. */
data class HomeSectionJson(val folderId: String, val title: String, val matched: Int, val articles: List<ArticleJson>)

data class HomeJson(val generatedAt: Long, val sections: List<HomeSectionJson>)
