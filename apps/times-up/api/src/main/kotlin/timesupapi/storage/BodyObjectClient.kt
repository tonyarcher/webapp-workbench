package timesupapi.storage
/** Opaque object-store for article bodies. Implementations must not log payloads. */
interface BodyObjectClient {
    fun put(key: String, bytes: ByteArray)
    fun get(key: String): ByteArray?
    fun delete(key: String)

    /** Up to maxKeys keys under prefix (single bounded page, unsorted). */
    fun listKeys(prefix: String, maxKeys: Int): List<String> = emptyList()
}
