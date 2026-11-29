package timesupapi.mcp
import org.springframework.http.HttpStatus
import org.springframework.stereotype.Component
import timesupapi.platform.ApiException
import java.util.UUID

@Component
class McpToolDispatcher(
    private val library: McpLibraryTools,
    private val articles: McpArticleTools,
    private val write: McpWriteTools,
    private val interests: McpInterestTools,
    private val interestWrite: McpInterestWriteTools,
) {
    private val readTools = setOf(
        "list_feeds",
        "list_folders",
        "search_articles",
        "open_summary",
        "fetch_body",
        "quote_highlight",
        "list_interests",
        "list_promotions",
        "explain_promotion",
        "list_import_status",
    )
    private val writeTools = setOf(
        "star_article",
        "save_for_later",
        "add_to_board",
        "approve_source_candidate",
        "skip_source_candidate",
    )

    fun execute(client: McpPrincipal, name: String, args: Map<String, Any?>): Any {
        val uid = client.userId
        if (name in readTools) return readTool(name, uid, args)
        if (name in writeTools) return writeWithConsent(client, name, args, uid)
        throw ApiException(HttpStatus.BAD_REQUEST, "unknown tool")
    }

    private fun readTool(name: String, uid: UUID, args: Map<String, Any?>): Any = when (name) {
        "list_feeds" -> library.feeds(uid)

        "list_folders" -> library.folders(uid)

        "search_articles" -> articles.search(uid, text(args, "q"))

        "open_summary" -> articles.summary(uid, text(args, "articleId"))

        "fetch_body" -> articles.body(uid, text(args, "articleId"))

        "quote_highlight" -> articles.quote(uid, text(args, "articleId"))

        "list_interests", "list_promotions", "explain_promotion", "list_import_status" ->
            interestReadTool(name, uid, args)

        else -> throw ApiException(HttpStatus.BAD_REQUEST, "unknown tool")
    }

    private fun interestReadTool(name: String, uid: UUID, args: Map<String, Any?>): Any = when (name) {
        "list_interests" -> interests.interests(uid)
        "list_promotions" -> interests.promotions(uid)
        "explain_promotion" -> interests.explainPromotion(uid, text(args, "articleId"))
        else -> interests.importStatus(uid)
    }

    private fun writeWithConsent(client: McpPrincipal, name: String, args: Map<String, Any?>, uid: UUID): Any {
        if (!client.writesEnabled) throw ApiException(HttpStatus.FORBIDDEN, "write tools require client consent")
        if (text(args, "confirm") != name) {
            throw ApiException(HttpStatus.BAD_REQUEST, "confirm must equal the tool name")
        }
        return when (name) {
            "star_article" -> write.star(uid, text(args, "articleId"))

            "save_for_later" -> write.save(uid, text(args, "articleId"))

            "add_to_board" -> write.board(uid, text(args, "articleId"), text(args, "boardId"))

            "approve_source_candidate" -> interestWrite.approve(
                uid,
                uuid(text(args, "sourceId")),
                text(args, "feedUrl"),
                text(args, "title"),
            )

            else -> interestWrite.skip(uid, uuid(text(args, "sourceId")), text(args, "reason"))
        }
    }

    private fun text(args: Map<String, Any?>, key: String): String =
        args[key]?.toString()?.trim()?.takeIf { it.isNotEmpty() }
            ?: throw ApiException(HttpStatus.BAD_REQUEST, key + " is required")

    private fun uuid(raw: String): UUID = try {
        UUID.fromString(raw)
    } catch (_: IllegalArgumentException) {
        throw ApiException(HttpStatus.BAD_REQUEST, "invalid source id")
    }
}
