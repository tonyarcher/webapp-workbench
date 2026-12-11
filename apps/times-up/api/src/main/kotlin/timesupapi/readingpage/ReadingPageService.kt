package timesupapi.readingpage

import org.springframework.dao.DataIntegrityViolationException
import org.springframework.http.HttpStatus
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import timesupapi.boards.BoardRepo
import timesupapi.boards.boardId
import timesupapi.boards.ownedBoard
import timesupapi.platform.ApiException
import java.security.MessageDigest
import java.security.SecureRandom
import java.time.Instant
import java.util.UUID

private val SLUG_PATTERN: Regex = Regex("^[a-z0-9][a-z0-9-]{2,40}$")
private const val MAX_HTML_CHARS: Int = 2_000_000
private const val TOKEN_BYTES: Int = 32

@Service
class ReadingPageService(private val pages: PublishedPageRepo, private val boards: BoardRepo) {
    @Transactional
    fun publish(userId: UUID, body: PublishBody): PublishResult {
        val slug = validatedSlug(body.slug)
        validatedContent(body)
        if (pages.existsBySlug(slug)) throw ApiException(HttpStatus.CONFLICT, "slug is taken")
        val token = newToken()
        try {
            pages.saveAndFlush(
                PublishedPageEntity(
                    userId = userId,
                    slug = slug,
                    title = body.title.trim(),
                    html = body.html,
                    boardId = validatedBoardId(userId, body.boardId),
                    tokenHash = sha256Hex(token),
                    createdAt = Instant.now(),
                ),
            )
        } catch (e: DataIntegrityViolationException) {
            throw ApiException(HttpStatus.CONFLICT, "slug is taken", e)
        }
        return PublishResult(slug = slug, token = token)
    }

    private fun validatedBoardId(userId: UUID, raw: String?): UUID? {
        val trimmed = raw?.trim()?.takeIf { it.isNotEmpty() } ?: return null
        return ownedBoard(boards, userId, boardId(trimmed)).id
    }

    private fun validatedSlug(raw: String): String {
        val slug = raw.trim().lowercase()
        if (!SLUG_PATTERN.matches(slug)) {
            throw ApiException(HttpStatus.BAD_REQUEST, "slug must be 3-41 chars of a-z, 0-9, -")
        }
        return slug
    }

    private fun validatedContent(body: PublishBody) {
        if (body.title.isBlank()) throw ApiException(HttpStatus.BAD_REQUEST, "title is required")
        if (body.html.isBlank() || body.html.length > MAX_HTML_CHARS) {
            throw ApiException(HttpStatus.BAD_REQUEST, "html must be 1-$MAX_HTML_CHARS chars")
        }
    }

    fun mine(userId: UUID): List<PublishedPageJson> = pages.findByUserIdOrderByCreatedAtDesc(userId).map {
        PublishedPageJson(
            slug = it.slug,
            title = it.title,
            boardId = it.boardId?.toString(),
            createdAt = it.createdAt.toEpochMilli(),
        )
    }

    @Transactional
    fun revoke(userId: UUID, slug: String) {
        val page = pages.findBySlug(slug) ?: throw ApiException(HttpStatus.NOT_FOUND, "page not found")
        if (page.userId != userId) throw ApiException(HttpStatus.NOT_FOUND, "page not found")
        pages.delete(page)
    }

    fun serve(slug: String, token: String?): String {
        val page = pages.findBySlug(slug) ?: throw ApiException(HttpStatus.NOT_FOUND, "page not found")
        val presented = sha256Hex(token.orEmpty())
        if (!MessageDigest.isEqual(presented.toByteArray(Charsets.UTF_8), page.tokenHash.toByteArray(Charsets.UTF_8))) {
            throw ApiException(HttpStatus.NOT_FOUND, "page not found")
        }
        return page.html
    }

    private fun newToken(): String {
        val bytes = ByteArray(TOKEN_BYTES)
        SecureRandom().nextBytes(bytes)
        return bytes.joinToString("") { "%02x".format(it) }
    }

    private fun sha256Hex(value: String): String =
        MessageDigest.getInstance("SHA-256").digest(value.toByteArray(Charsets.UTF_8))
            .joinToString("") { "%02x".format(it) }
}
