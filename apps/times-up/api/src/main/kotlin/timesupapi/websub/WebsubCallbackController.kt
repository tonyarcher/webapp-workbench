package timesupapi.websub

import jakarta.servlet.http.HttpServletRequest
import org.springframework.http.HttpStatus
import org.springframework.http.HttpStatusCode
import org.springframework.http.MediaType
import org.springframework.http.ResponseEntity
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestHeader
import org.springframework.web.bind.annotation.RequestParam
import org.springframework.web.bind.annotation.RestController
import timesupapi.feeds.FeedEntity
import timesupapi.feeds.FeedRepo
import timesupapi.ingest.IngestService
import timesupapi.platform.ApiException
import timesupapi.platform.MAX_CONTENT_BYTES
import java.io.ByteArrayOutputStream
import java.security.MessageDigest
import java.time.Instant
import java.util.UUID

private const val READ_CHUNK_BYTES = 8_192
private const val HTTP_PAYLOAD_TOO_LARGE = 413

/** Hub callbacks: unauthenticated and unversioned; the per-feed token is the capability. */
@RestController
class WebsubCallbackController(
    private val feeds: FeedRepo,
    private val subs: WebsubService,
    private val ingest: IngestService,
) {
    @GetMapping("/websub/callback/{feedId}")
    fun verify(
        @PathVariable feedId: UUID,
        @RequestParam(value = "token", required = false) token: String?,
        @RequestParam(value = "hub.mode", required = false) mode: String?,
        @RequestParam(value = "hub.topic", required = false) topic: String?,
        @RequestParam(value = "hub.challenge", required = false) challenge: String?,
        @RequestParam(value = "hub.lease_seconds", required = false) lease: String?,
    ): ResponseEntity<String> {
        val row = authedRow(feedId, token, topic)
        val answer = challenge?.ifBlank { null }
            ?: throw ApiException(HttpStatus.BAD_REQUEST, "missing challenge")
        return when (mode) {
            "subscribe" -> {
                subs.verifiedSubscribe(row, lease?.toLongOrNull(), Instant.now())
                challengeOk(answer)
            }

            "unsubscribe" -> {
                subs.verifiedUnsubscribe(row)
                challengeOk(answer)
            }

            else -> throw ApiException(HttpStatus.BAD_REQUEST, "unknown mode")
        }
    }

    @PostMapping("/websub/callback/{feedId}")
    fun push(
        @PathVariable feedId: UUID,
        @RequestParam(value = "token", required = false) token: String?,
        @RequestHeader(value = "X-Hub-Signature", required = false) signature: String?,
        request: HttpServletRequest,
    ): ResponseEntity<Void> {
        val (feed, row) = pushTargets(feedId, token)
        val body = boundedBody(request)
        if (!validHubSignature(row.secret, body, signature)) {
            throw ApiException(HttpStatus.FORBIDDEN, "invalid signature")
        }
        ingestPush(feed, String(body, Charsets.UTF_8))
        return ResponseEntity.noContent().build()
    }

    private fun authedRow(feedId: UUID, token: String?, topic: String?): WebsubEntity {
        val row = feeds.findById(feedId).orElse(null)?.let { subs.findRow(feedId) }
        if (row == null || !tokenMatch(token, row.secret) || topic != row.topicUrl) {
            throw ApiException(HttpStatus.NOT_FOUND, "not found")
        }
        return row
    }

    private fun pushTargets(feedId: UUID, token: String?): Pair<FeedEntity, WebsubEntity> {
        val feed = feeds.findById(feedId).orElse(null)
        val row = feed?.let { subs.findRow(feedId) }
        if (feed == null || row == null || !tokenMatch(token, row.secret)) {
            throw ApiException(HttpStatus.NOT_FOUND, "not found")
        }
        return feed to row
    }

    @Suppress("TooGenericExceptionCaught")
    private fun ingestPush(feed: FeedEntity, text: String) {
        try {
            ingest.ingestXml(feed, text)
        } catch (_: Exception) {
            throw ApiException(HttpStatus.BAD_REQUEST, "invalid feed")
        }
    }

    private fun boundedBody(request: HttpServletRequest): ByteArray {
        val out = ByteArrayOutputStream()
        val input = request.inputStream
        val chunk = ByteArray(READ_CHUNK_BYTES)
        while (true) {
            val read = input.read(chunk)
            if (read < 0) break
            out.write(chunk, 0, read)
            if (out.size() > MAX_CONTENT_BYTES) throw tooLarge()
        }
        return out.toByteArray()
    }
}

private fun tokenMatch(token: String?, secret: String): Boolean =
    token != null && MessageDigest.isEqual(token.toByteArray(), secret.toByteArray())

private fun tooLarge(): ApiException = ApiException(
    HttpStatusCode.valueOf(HTTP_PAYLOAD_TOO_LARGE),
    "request body too large",
)

private fun challengeOk(answer: String): ResponseEntity<String> = ResponseEntity.ok()
    .contentType(MediaType.TEXT_PLAIN)
    .body(answer)
