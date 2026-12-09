package timesupapi.fetch

import timesupapi.platform.closeQuietly
import java.io.BufferedInputStream
import java.io.IOException
import java.net.InetSocketAddress
import java.net.Socket

private const val NANOS_PER_MILLI_POST: Long = 1_000_000L
private const val ROUNDING_NANOS_POST: Long = 999_999L

/** POST variant of sendPinned: same pinned exchange, with a request body. */
internal fun sendPinnedPost(
    rawUrl: String,
    resolver: PublicDnsResolver,
    timeoutMs: Long,
    requestHeaders: Map<String, String>,
    body: ByteArray,
    maxBytes: Int,
    contentType: String = "application/json",
): PinnedResponse {
    val target = targetOf(rawUrl, resolver.allowLocal)
    val deadline = System.nanoTime() + timeoutMs * NANOS_PER_MILLI_POST
    var lastError: IOException? = null
    for (address in resolver.lookup(target.host)) {
        try {
            return exchangePost(target, requestHeaders, body, timeoutMs, maxBytes, address, deadline, contentType)
        } catch (err: IOException) {
            lastError = err
        }
    }
    throw lastError ?: IOException("unresolvable host")
}

private fun exchangePost(
    target: HttpTarget,
    requestHeaders: Map<String, String>,
    body: ByteArray,
    timeoutMs: Long,
    maxBytes: Int,
    address: java.net.InetAddress,
    deadlineNanos: Long,
    contentType: String,
): PinnedResponse {
    val raw = Socket()
    try {
        val remaining = deadlineNanos - System.nanoTime()
        if (remaining <= 0) throw java.net.SocketTimeoutException("Request timed out")
        val connectTimeout = minOf(
            timeoutMs,
            (remaining + ROUNDING_NANOS_POST) / NANOS_PER_MILLI_POST,
        ).toInt().coerceAtLeast(1)
        raw.connect(InetSocketAddress(address, target.port), connectTimeout)
        armTimeout(raw, deadlineNanos)
        val socket = openSocket(raw, target, deadlineNanos)
        try {
            val input = DeadlineInputStream(BufferedInputStream(socket.getInputStream()), socket, deadlineNanos)
            armTimeout(socket, deadlineNanos)
            writePostRequest(socket, target, requestHeaders, body, contentType)
            return readResponse(input, maxBytes)
        } finally {
            closeQuietly(socket)
        }
    } finally {
        closeQuietly(raw)
    }
}

private fun writePostRequest(
    socket: Socket,
    target: HttpTarget,
    requestHeaders: Map<String, String>,
    body: ByteArray,
    contentType: String,
) {
    val lines = mutableListOf(
        "POST ${target.requestTarget} HTTP/1.1",
        "Host: ${target.authority}",
        "Connection: close",
        "Accept-Encoding: identity",
        "Content-Type: $contentType",
        "Content-Length: ${body.size}",
    )
    requestHeaders.forEach { (name, value) ->
        require(!name.contains('\r') && !name.contains('\n') && !value.contains('\r') && !value.contains('\n')) {
            "Invalid request header"
        }
        if (!lines.any { it.startsWith("$name:", ignoreCase = true) }) lines.add("$name: $value")
    }
    val head = (lines.joinToString("\r\n", postfix = "\r\n\r\n")).toByteArray(Charsets.ISO_8859_1)
    val output = socket.getOutputStream()
    output.write(head)
    output.write(body)
    output.flush()
}
