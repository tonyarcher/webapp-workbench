package timesupapi.boards

import org.springframework.dao.DataIntegrityViolationException
import org.springframework.http.HttpStatus
import org.springframework.web.bind.annotation.DeleteMapping
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RestController
import timesupapi.platform.ApiException
import timesupapi.platform.IdentityUser
import timesupapi.platform.toJson
import java.util.UUID

/**
 * Per-board sharing by link. The owner mints an unguessable token; anyone
 * holding the link can read the board through the public endpoint without
 * signing in — the token is the capability. The app itself renders shared
 * boards only for signed-in accounts. Revoking clears the token; rotation
 * is revoke plus mint.
 */
@RestController
class BoardShareController(
    private val user: IdentityUser,
    private val boards: BoardRepo,
    private val entries: BoardEntryRepo,
) {
    @PostMapping("/boards/{id}/share", headers = ["X-Api-Version=1"])
    fun share(@PathVariable id: String): BoardShareJson {
        val board = ownedBoard(boards, user.id, boardId(id))
        board.shareToken?.let { return BoardShareJson(it) }
        repeat(SHARE_MINT_ATTEMPTS) {
            board.shareToken = newShareToken()
            try {
                boards.saveAndFlush(board)
                return BoardShareJson(board.shareToken!!)
            } catch (_: DataIntegrityViolationException) {
                // Token collision: retry with a fresh token.
            }
        }
        throw ApiException(HttpStatus.CONFLICT, "could not mint a share link")
    }

    @DeleteMapping("/boards/{id}/share", headers = ["X-Api-Version=1"])
    fun revoke(@PathVariable id: String): BoardJson {
        val board = ownedBoard(boards, user.id, boardId(id))
        board.shareToken = null
        return boards.save(board).toJson()
    }

    @GetMapping("/boards/shared/{token}", headers = ["X-Api-Version=1"])
    fun shared(@PathVariable token: String): SharedBoardJson {
        val board = boards.findByShareToken(token)
            ?: throw ApiException(HttpStatus.NOT_FOUND, "shared board not found")
        val rows = entries.findByBoardIdOrderBySortOrderAscAddedAtAsc(board.id!!)
        return SharedBoardJson(board.title, rows.map { it.toJson() })
    }
}

private const val SHARE_MINT_ATTEMPTS = 3

private fun newShareToken(): String = UUID.randomUUID().toString().replace("-", "")
