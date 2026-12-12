package timesupapi.fetch

/**
 * Shared fake transport for fetch tests: records requests, answers from a
 * handler lambda, and mirrors the real transport's URL validation. No sockets.
 */
internal class FakePinnedTransport(
    private val handler: (url: String, headers: Map<String, String>) -> PinnedResponse,
) : PinnedTransport {
    val requests = mutableListOf<Pair<String, Map<String, String>>>()

    override fun get(
        url: String,
        resolver: PublicDnsResolver,
        timeoutMs: Long,
        headers: Map<String, String>,
        maxBytes: Int,
    ): PinnedResponse {
        val target = targetOf(url, resolver.allowLocal)
        // Mirror the real exchange: IP-literal hosts still go through lookup
        // validation (private-range refusal); names are left to the handler.
        if (target.host.count { it == '.' } == 3 && target.host.all { it.isDigit() || it == '.' }) {
            resolver.lookup(target.host)
        }
        requests.add(url to headers)
        return handler(url, headers)
    }

    override fun post(
        url: String,
        resolver: PublicDnsResolver,
        timeoutMs: Long,
        headers: Map<String, String>,
        body: ByteArray,
        maxBytes: Int,
        contentType: String,
    ): PinnedResponse = throw UnsupportedOperationException("POST unused")
}

internal fun fakeResponse(
    status: Int,
    body: ByteArray = ByteArray(0),
    headers: Map<String, String> = emptyMap(),
): PinnedResponse = PinnedResponse(status, headers.mapValues { listOf(it.value) }, body)
