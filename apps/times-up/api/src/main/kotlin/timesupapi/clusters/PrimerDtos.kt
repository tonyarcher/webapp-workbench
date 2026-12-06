package timesupapi.clusters

data class PrimerRowJson(
    val articleId: String,
    val title: String,
    val link: String? = null,
    val feedTitle: String? = null,
    val publishedAt: Long,
    val role: String,
    val excerpt: String? = null,
)

data class PrimerJson(
    val clusterId: String,
    val label: String,
    val memberCount: Int,
    val sourceCount: Int,
    val generatedAt: Long,
    val cached: Boolean,
    val essential: List<PrimerRowJson>,
)
