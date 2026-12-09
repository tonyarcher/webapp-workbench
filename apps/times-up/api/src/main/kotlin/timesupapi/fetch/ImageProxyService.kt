package timesupapi.fetch

import org.springframework.http.HttpStatus
import org.springframework.http.HttpStatusCode
import org.springframework.stereotype.Service
import timesupapi.platform.ApiException
import timesupapi.platform.safeHttpUrl
import java.net.InetAddress

private const val PROXY_TIMEOUT_MS = 15_000L
private const val PROXY_MAX_BYTES = 5_000_000
private const val HTTP_PAYLOAD_TOO_LARGE = 413

data class ProxiedImage(val bytes: ByteArray, val contentType: String)

/**
 * Same-origin image bytes for the offline pack. Browsers refuse third-party
 * fetches under the app CSP, so the pack posts image URLs here instead.
 * SSRF safety comes from the pinned DNS resolver, a 5 MB cap, and an
 * image-only content-type gate.
 */
@Service
class ImageProxyService(
    private val resolve: (String) -> Array<InetAddress> = InetAddress::getAllByName,
    private val now: () -> Long = System::currentTimeMillis,
    private val allowLocal: Boolean = false,
    private val transport: PinnedTransport = SocketPinnedTransport,
) {
    fun fetch(rawUrl: String): ProxiedImage {
        val url = validatedUrl(rawUrl)
        val response = fetchedBytes(url)
        requireOk(response)
        return toImage(response)
    }

    private fun validatedUrl(rawUrl: String): String =
        safeHttpUrl(rawUrl.trim()) ?: throw ApiException(HttpStatus.BAD_REQUEST, "invalid image URL")

    private fun fetchedBytes(url: String): PinnedResponse {
        val response = runCatching {
            transport.get(
                url,
                PublicDnsResolver(allowLocal = allowLocal, resolve = resolve, now = now),
                PROXY_TIMEOUT_MS,
                mapOf("Accept" to "image/*", "User-Agent" to "workbench-image-proxy"),
                PROXY_MAX_BYTES,
            )
        }.getOrElse { err ->
            throw mapFetchError(err)
        }
        return response
    }

    private fun mapFetchError(err: Throwable): ApiException = when (err) {
        is BodyTooLargeException ->
            ApiException(HttpStatusCode.valueOf(HTTP_PAYLOAD_TOO_LARGE), "image too large")

        is InvalidHttpResponseException,
        is java.io.IOException,
        is IllegalArgumentException,
        -> ApiException(HttpStatus.BAD_GATEWAY, "image fetch failed")

        else -> throw err
    }

    private fun requireOk(response: PinnedResponse) {
        if (response.status !in 200..299) throw ApiException(HttpStatus.BAD_GATEWAY, "image fetch failed")
    }

    private fun toImage(response: PinnedResponse): ProxiedImage {
        val contentType = response.headers.entries
            .firstOrNull { (name, _) -> name.equals("content-type", ignoreCase = true) }
            ?.value?.firstOrNull()?.substringBefore(';')?.trim()?.lowercase()
            ?: throw ApiException(HttpStatus.UNSUPPORTED_MEDIA_TYPE, "image has no content type")
        if (!contentType.startsWith("image/")) throw ApiException(HttpStatus.UNSUPPORTED_MEDIA_TYPE, "not an image")
        return ProxiedImage(response.body, contentType)
    }
}
