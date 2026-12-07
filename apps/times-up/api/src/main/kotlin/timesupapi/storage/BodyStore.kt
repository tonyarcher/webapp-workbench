package timesupapi.storage
/** One stored text payload, still compressed when [gzip] is true. */
data class StoredText(val bytes: ByteArray, val gzip: Boolean)

/** One body read: the text and whether it came from the store. */
data class BodyResult(val html: String?, val fromStore: Boolean)

/**
 * Storage for article bodies, keyed by the article id that is stable across
 * every tier. Bodies are gzip-compressed in the object store; readers that need
 * text inflate, and [getRaw] hands the compressed bytes on untouched.
 */
interface BodyStore {
    fun get(articleId: String): String?
    fun put(articleId: String, html: String)

    /** Compressed payload for a streaming response. Null when there is no body. */
    fun getRaw(articleId: String): StoredText?

    /**
     * Read a body, fetching it only on a miss. A missing or broken store never
     * breaks the view: the fetched body still goes to the caller, and a failed
     * fetch simply leaves the caller with no body.
     */
    fun getOrFetch(articleId: String, fetch: () -> String?): BodyResult {
        val cached = runCatching { get(articleId) }.getOrNull()
        if (!cached.isNullOrBlank()) return BodyResult(cached, true)
        val fetched = runCatching { fetch() }.getOrNull()
        if (fetched.isNullOrBlank()) return BodyResult(null, false)
        try {
            put(articleId, fetched)
        } catch (_: Exception) {
            // A failed cache write must not lose the fetched body.
        }
        return BodyResult(fetched, false)
    }
}
