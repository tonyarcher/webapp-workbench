package timesupapi.boards

import com.fasterxml.jackson.databind.ObjectMapper
import timesupapi.webhooks.WebhookFiringService

/** Board webhook payloads + firing (G3), extracted from BoardEntryController. */
class BoardWebhookEvents(
    private val webhooks: WebhookFiringService,
    private val mapper: ObjectMapper = ObjectMapper(),
) {
    fun entryAdded(board: BoardEntity, row: BoardEntryEntity) {
        val node = mapper.createObjectNode()
        node.put("boardId", board.id.toString())
        node.put("boardTitle", board.title)
        node.put("articleId", row.articleId)
        node.put("entryId", row.id?.toString())
        webhooks.fire("board.entry_added", mapper.writeValueAsString(node), board.id.toString())
    }

    fun entryRemoved(board: BoardEntity, articleId: String) {
        val node = mapper.createObjectNode()
        node.put("boardId", board.id.toString())
        node.put("boardTitle", board.title)
        node.put("articleId", articleId)
        webhooks.fire("board.entry_removed", mapper.writeValueAsString(node), board.id.toString())
    }
}
