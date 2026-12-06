package timesupapi.clusters

data class StorylineEntryJson(
    val articleId: String,
    val title: String,
    val link: String? = null,
    val feedId: String,
    val feedTitle: String? = null,
    val publishedAt: Long,
    val summary: String? = null,
    val origin: Boolean = false,
    val newSource: Boolean = false,
    val key: Boolean = false,
)

data class StorylineRecentJson(
    val articleId: String,
    val title: String,
    val link: String? = null,
    val publishedAt: Long,
)

data class StandsNowJson(val latestAt: Long, val sourceCount: Int, val recent: List<StorylineRecentJson>)

data class StorylineJson(
    val cluster: TopicClusterJson,
    val totalMembers: Int,
    val timeline: List<StorylineEntryJson>,
    val standsNow: StandsNowJson,
)
