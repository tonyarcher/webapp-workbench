package timesupapi.discover

data class SimilarFeedJson(
    val feedId: String,
    val title: String,
    val xmlUrl: String,
    val coReaders: Long,
    val reasons: List<String>,
)

data class SimilarFeedsJson(val feedId: String, val feedTitle: String, val recommendations: List<SimilarFeedJson>)
