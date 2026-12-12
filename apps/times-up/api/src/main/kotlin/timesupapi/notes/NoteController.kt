package timesupapi.notes
import org.springframework.data.domain.PageRequest
import org.springframework.http.HttpStatus
import org.springframework.web.bind.annotation.DeleteMapping
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PutMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RestController
import timesupapi.articles.ArticleRepo
import timesupapi.feeds.OkBody
import timesupapi.platform.ApiException
import timesupapi.platform.IdentityUser
import java.time.Instant

private const val MAX_NOTE_CHARS = 10_000
private const val LIST_LIMIT = 500

/**
 * Per-article user notes, synced across devices. Last write wins per
 * (user, article): a PUT replaces the body and stamps updated_at. An
 * empty body deletes the note.
 */
@RestController
class NoteController(
    private val user: IdentityUser,
    private val notes: UserNoteRepo,
    private val articles: ArticleRepo,
) {
    @GetMapping("/notes", headers = ["X-Api-Version=1"])
    fun list(): UserNoteListJson = UserNoteListJson(
        notes.findByUserIdOrderByUpdatedAtDesc(user.id, PageRequest.of(0, LIST_LIMIT)).map { it.toJson() },
    )

    @GetMapping("/notes/{articleId}", headers = ["X-Api-Version=1"])
    fun get(@PathVariable articleId: String): UserNoteJson {
        val id = articleId(articleId)
        return notes.findByUserIdAndArticleId(user.id, id)?.toJson() ?: UserNoteJson(id, "", 0)
    }

    @PutMapping("/notes/{articleId}", headers = ["X-Api-Version=1"])
    fun save(@PathVariable articleId: String, @RequestBody body: NoteBody): UserNoteJson {
        val id = articleId(articleId)
        val text = validatedText(body)
        val existing = notes.findByUserIdAndArticleId(user.id, id)
        val currentUpdatedAt = existing?.updatedAt?.toEpochMilli() ?: 0
        if (body.baseUpdatedAt != null && body.baseUpdatedAt != currentUpdatedAt) {
            throw ApiException(HttpStatus.CONFLICT, "note changed on another device")
        }
        if (text.isBlank()) {
            notes.findByUserIdAndArticleId(user.id, id)?.let { notes.delete(it) }
            return UserNoteJson(id, "", 0)
        }
        if (!articles.existsById(id)) {
            throw ApiException(HttpStatus.NOT_FOUND, "article not found")
        }
        val row = existing ?: UserNoteEntity(userId = user.id, articleId = id)
        row.body = text
        row.updatedAt = Instant.now()
        return notes.save(row).toJson()
    }

    @DeleteMapping("/notes/{articleId}", headers = ["X-Api-Version=1"])
    fun remove(@PathVariable articleId: String): OkBody {
        notes.findByUserIdAndArticleId(user.id, articleId(articleId))?.let { notes.delete(it) }
        return OkBody()
    }

    private fun validatedText(body: NoteBody): String {
        val text = body.body ?: throw ApiException(HttpStatus.BAD_REQUEST, "body is required")
        if (text.length > MAX_NOTE_CHARS) throw ApiException(HttpStatus.BAD_REQUEST, "note too large")
        return text
    }

    private fun articleId(raw: String): String = raw.trim().takeIf { it.isNotEmpty() }
        ?: throw ApiException(HttpStatus.BAD_REQUEST, "articleId is required")

    private fun UserNoteEntity.toJson(): UserNoteJson = UserNoteJson(articleId, body, updatedAt.toEpochMilli())
}
