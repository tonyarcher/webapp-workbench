package timesupapi.platform

/** Best-effort close; any in-flight error matters more than a close failure. */
fun closeQuietly(closeable: java.io.Closeable) {
    try {
        closeable.close()
    } catch (_: Exception) {
        // Best effort; the original error (if any) matters more.
    }
}
