package siloapi.library

/**
 * Named retention and row-cap policy for Silo's global feed/article library.
 *
 * The article window matches the largest pick window
 * (ArticleController.MAX_SINCE_HOURS = 720 hours = 30 days), so pruning never
 * removes an article a valid picks request could still ask for. Imports only
 * check new rows against the cap, and the pruner evicts the oldest
 * unreferenced articles when the library is already over its row cap.
 */
object LibraryPolicy {
    const val DEFAULT_RETENTION_DAYS = 30L
    const val MIN_RETENTION_DAYS = 1L
    const val MAX_RETENTION_DAYS = 365L
    const val MAX_ARTICLES = 100_000L
    const val MAX_FEEDS = 5_000L
    const val PRUNE_BATCH_SIZE = 500
    const val DEFAULT_PRUNE_EMPTY_FEEDS = true

    fun retentionDays(raw: String?): Long {
        val parsed = raw?.toLongOrNull() ?: DEFAULT_RETENTION_DAYS
        return parsed.coerceIn(MIN_RETENTION_DAYS, MAX_RETENTION_DAYS)
    }

    fun pruneEmptyFeeds(raw: String?): Boolean =
        raw?.trim()?.lowercase()?.toBooleanStrictOrNull() ?: DEFAULT_PRUNE_EMPTY_FEEDS
}
