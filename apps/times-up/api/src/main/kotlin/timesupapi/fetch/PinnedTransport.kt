package timesupapi.fetch

/**
 * Transport seam for the pinned exchange: production delegates to the real
 * socket implementation; tests substitute a fake with canned responses.
 */
interface PinnedTransport {
    fun get(
        url: String,
        resolver: PublicDnsResolver,
        timeoutMs: Long,
        headers: Map<String, String>,
        maxBytes: Int,
    ): PinnedResponse

    fun post(
        url: String,
        resolver: PublicDnsResolver,
        timeoutMs: Long,
        headers: Map<String, String>,
        body: ByteArray,
        maxBytes: Int,
        contentType: String = "application/json",
    ): PinnedResponse
}

/** Production transport: the real pinned-DNS socket exchange. */
object SocketPinnedTransport : PinnedTransport {
    override fun get(
        url: String,
        resolver: PublicDnsResolver,
        timeoutMs: Long,
        headers: Map<String, String>,
        maxBytes: Int,
    ): PinnedResponse = sendPinned(url, resolver, timeoutMs, headers, maxBytes)

    override fun post(
        url: String,
        resolver: PublicDnsResolver,
        timeoutMs: Long,
        headers: Map<String, String>,
        body: ByteArray,
        maxBytes: Int,
        contentType: String,
    ): PinnedResponse = sendPinnedPost(url, resolver, timeoutMs, headers, body, maxBytes, contentType)
}

/**
 * Pure request-head builder shared by GET/POST writers: custom headers are
 * appended only when not already present, and CR/LF injection is rejected.
 */
internal fun requestHead(
    method: String,
    target: HttpTarget,
    requestHeaders: Map<String, String>,
    extraLines: List<String> = emptyList(),
): String {
    val lines = mutableListOf(
        "$method ${target.requestTarget} HTTP/1.1",
        "Host: ${target.authority}",
        "Connection: close",
        "Accept-Encoding: identity",
    )
    lines.addAll(extraLines)
    requestHeaders.forEach { (name, value) ->
        require(!name.contains('\r') && !name.contains('\n') && !value.contains('\r') && !value.contains('\n')) {
            "Invalid request header"
        }
        if (!lines.any { it.startsWith("$name:", ignoreCase = true) }) lines.add("$name: $value")
    }
    return lines.joinToString("\r\n", postfix = "\r\n\r\n")
}
