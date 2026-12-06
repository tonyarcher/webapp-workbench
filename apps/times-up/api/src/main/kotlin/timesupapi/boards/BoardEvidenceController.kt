package timesupapi.boards
import org.springframework.dao.DataIntegrityViolationException
import org.springframework.http.HttpStatus
import org.springframework.transaction.annotation.Transactional
import org.springframework.web.bind.annotation.DeleteMapping
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.PutMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RestController
import timesupapi.articles.ArticleRepo
import timesupapi.feeds.FeedRepo
import timesupapi.feeds.OkBody
import timesupapi.feeds.SubscriptionRepo
import timesupapi.platform.ApiException
import timesupapi.platform.IdentityUser
import timesupapi.platform.isUuid
import timesupapi.platform.toJson
import timesupapi.provenance.ArticleEvidenceRepo
import java.util.UUID

/** Evidence tray pins (L2): verbatim provenance slices pinned onto a board,
 *  ordered like entries and exported with the case file. */
@RestController
class BoardEvidenceController(
    private val user: IdentityUser,
    private val boards: BoardRepo,
    private val pins: BoardEvidencePinRepo,
    private val articles: ArticleRepo,
    private val feeds: FeedRepo,
    private val subs: SubscriptionRepo,
    private val evidence: ArticleEvidenceRepo,
) {
    @GetMapping("/boards/{id}/evidence", headers = ["X-Api-Version=1"])
    fun list(@PathVariable id: String): BoardEvidencePinListJson {
        val board = ownedBoard(boards, user.id, boardId(id))
        val rows = pins.findByBoardIdOrderBySortOrderAscAddedAtAsc(board.id!!)
        return BoardEvidencePinListJson(rows.map { it.toJson() })
    }

    /** Pinning the same evidence twice returns the existing pin, so a
     *  double click cannot create a duplicate tray row. */
    @PostMapping("/boards/{id}/evidence", headers = ["X-Api-Version=1"])
    fun pin(@PathVariable id: String, @RequestBody body: BoardEvidencePinBody): BoardEvidencePinJson {
        val board = ownedBoard(boards, user.id, boardId(id))
        val articleId = requiredText(body.articleId, "articleId")
        val evidenceId = requiredText(body.evidenceId, "evidenceId")
        pins.findByBoardIdAndEvidenceId(board.id!!, evidenceId)?.let { return it.toJson() }
        val article = resolveSubscribedArticle(articles, subs, user.id, articleId)
        val slice = evidence.findById(evidenceId).orElseThrow { notFound("evidence not found") }
        if (slice.articleId != articleId) throw notFound("evidence not found")
        val row = newEvidencePin(feeds, pins, board.id!!, article, slice)
        return try {
            pins.save(row).toJson()
        } catch (_: DataIntegrityViolationException) {
            pins.findByBoardIdAndEvidenceId(board.id!!, evidenceId)?.toJson()
                ?: throw ApiException(HttpStatus.CONFLICT, "Unable to pin evidence")
        }
    }

    @DeleteMapping("/boards/{id}/evidence/{pinId}", headers = ["X-Api-Version=1"])
    @Transactional
    fun remove(@PathVariable id: String, @PathVariable pinId: String): OkBody {
        val board = ownedBoard(boards, user.id, boardId(id))
        pins.deleteByBoardIdAndId(board.id!!, pinUuid(pinId))
        return OkBody()
    }

    @PutMapping("/boards/{id}/evidence/{pinId}", headers = ["X-Api-Version=1"])
    fun note(
        @PathVariable id: String,
        @PathVariable pinId: String,
        @RequestBody body: BoardNoteBody,
    ): BoardEvidencePinJson {
        val board = ownedBoard(boards, user.id, boardId(id))
        val row = pins.findByBoardIdAndId(board.id!!, pinUuid(pinId))
            ?: throw notFound("evidence pin not found")
        row.note = body.note?.trim() ?: ""
        return pins.save(row).toJson()
    }

    @PostMapping("/boards/{id}/evidence/reorder", headers = ["X-Api-Version=1"])
    @Transactional
    fun reorder(@PathVariable id: String, @RequestBody body: BoardEvidencePinIdsBody): OkBody {
        val board = ownedBoard(boards, user.id, boardId(id))
        val pinIds = body.pinIds ?: throw ApiException(HttpStatus.BAD_REQUEST, "pinIds array is required")
        if (pinIds.isNotEmpty()) applyOrder(board.id!!, pinIds.map { pinUuid(it) })
        return OkBody()
    }

    private fun applyOrder(boardId: UUID, pinIds: List<UUID>) {
        val order = pinIds.withIndex().associate { it.value to it.index }
        val rows = pins.findByBoardIdAndIdIn(boardId, pinIds)
        rows.forEach { it.sortOrder = order[it.id] ?: it.sortOrder }
        pins.saveAll(rows)
    }

    private fun requiredText(raw: String?, field: String): String = raw?.trim()?.takeIf { it.isNotEmpty() }
        ?: throw ApiException(HttpStatus.BAD_REQUEST, field + " is required")

    private fun pinUuid(raw: String): UUID =
        if (isUuid(raw)) UUID.fromString(raw) else throw ApiException(HttpStatus.BAD_REQUEST, "invalid pin id")

    private fun notFound(message: String) = ApiException(HttpStatus.NOT_FOUND, message)
}
