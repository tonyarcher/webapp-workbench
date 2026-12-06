package timesupapi.numbers

data class NumberHitJson(
    val evidenceId: String,
    val articleId: String,
    val title: String,
    val link: String? = null,
    val feedTitle: String? = null,
    val publishedAt: Long,
    val raw: String,
    val value: Double,
    val unit: String,
    val sentence: String,
)

data class DisagreementValueJson(val value: Double, val articleIds: List<String>, val feedTitles: List<String>)

data class DisagreementJson(
    val clusterId: String,
    val label: String,
    val unit: String,
    val values: List<DisagreementValueJson>,
)

data class NumbersResponseJson(val numbers: List<NumberHitJson>, val disagreements: List<DisagreementJson>)
