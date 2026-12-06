package timesupapi.corrections

data class CorrectionJson(
    val articleId: String,
    val title: String,
    val link: String? = null,
    val feedTitle: String? = null,
    val kind: String,
    val matched: String,
    val snippet: String,
    val publishedAt: Long,
)

data class CorrectionListJson(val items: List<CorrectionJson>)
