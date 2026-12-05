package timesupapi.boards
import timesupapi.articles.ArticleEntity
import timesupapi.feeds.FeedRepo
import timesupapi.provenance.ArticleEvidenceEntity
import java.util.UUID

internal fun nextEvidencePinSortOrder(pins: BoardEvidencePinRepo, boardId: UUID): Int =
    (pins.findFirstByBoardIdOrderBySortOrderDesc(boardId)?.sortOrder ?: -1) + 1

/** Snapshot one evidence slice onto a board at pin time, like board entries. */
internal fun newEvidencePin(
    feeds: FeedRepo,
    pins: BoardEvidencePinRepo,
    boardId: UUID,
    article: ArticleEntity,
    slice: ArticleEvidenceEntity,
): BoardEvidencePinEntity {
    val feed = feeds.findById(article.feedId).orElse(null)
    return BoardEvidencePinEntity(
        boardId = boardId,
        articleId = article.id,
        articleTitle = article.title,
        feedTitle = feed?.title,
        link = article.link,
        evidenceId = slice.id,
        kind = slice.kind,
        evidenceText = slice.evidenceText,
        sortOrder = nextEvidencePinSortOrder(pins, boardId),
    )
}
