package timesupapi.fetch
data class FetchResult(
    val status: Int,
    val text: String? = null,
    val etag: String? = null,
    val lastModified: String? = null,
    val finalUrl: String? = null,
    val movedPermanently: Boolean = false,
)

interface FeedFetcher {
    fun fetch(url: String, etag: String? = null, lastModified: String? = null): FetchResult
}
