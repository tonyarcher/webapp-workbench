package timesupapi.fetch

/**
 * The robots gate denied this fetch. A distinct type lets ingestion record a
 * policy block instead of a transient failure; it still extends
 * IllegalStateException so existing catch blocks keep working.
 */
class RobotsBlockedException(message: String = MESSAGE) : IllegalStateException(message) {
    companion object {
        const val MESSAGE: String = "blocked by robots.txt"
    }
}
