package timesupapi.clusters

data class SpectrumOutletJson(
    val feedId: String,
    val feedTitle: String?,
    val domain: String?,
    val count: Int,
    val share: Double,
)

data class SpectrumPieceJson(
    val articleId: String,
    val title: String,
    val link: String? = null,
    val feedTitle: String? = null,
    val domain: String? = null,
    val publishedAt: Long,
    val label: String,
    val canonicalId: String? = null,
)

data class SpectrumJson(
    val cluster: TopicClusterJson,
    val outlets: List<SpectrumOutletJson>,
    val pieces: List<SpectrumPieceJson>,
)
