package timesupapi.articles

import org.springframework.data.jpa.repository.Query
import org.springframework.data.repository.Repository
import org.springframework.data.repository.query.Param
import java.time.Instant
import java.util.UUID

/** Narrow candidate row: enough to rank a folder, not enough to render it. */
interface HomeCandidateRow {
    val folderId: UUID
    val articleId: String
    val title: String
    val hot: Float
    val publishedAt: Instant
    val wasRead: Boolean
}

/**
 * The map half of the home aggregate: one window query over every folder the
 * reader owns, bounded to [candidateLimit] rows per folder. Each feed first
 * takes its own bounded top rows through a LATERAL index scan; the folder
 * window then ranks that small union instead of every stored article. Unread
 * filtering happens inside the lateral so read rows cannot consume a feed's
 * budget, and the state join uses the (user_id, article_id) primary key.
 *
 * [since] is always bound (epoch means "all") so Postgres never has to infer
 * the type of a null timestamp parameter.
 */
interface HomeQuery : Repository<ArticleEntity, String> {
    @Query(
        value = CANDIDATES_HEAD + HOT_FEED_ORDER + CANDIDATES_MID + HOT_FOLDER_ORDER + CANDIDATES_TAIL,
        nativeQuery = true,
    )
    fun hotCandidates(
        @Param("userId") userId: UUID,
        @Param("unreadOnly") unreadOnly: Boolean,
        @Param("since") since: Instant,
        @Param("candidateLimit") candidateLimit: Int,
    ): List<HomeCandidateRow>

    @Query(
        value = CANDIDATES_HEAD + NEWEST_FEED_ORDER + CANDIDATES_MID + NEWEST_FOLDER_ORDER + CANDIDATES_TAIL,
        nativeQuery = true,
    )
    fun newestCandidates(
        @Param("userId") userId: UUID,
        @Param("unreadOnly") unreadOnly: Boolean,
        @Param("since") since: Instant,
        @Param("candidateLimit") candidateLimit: Int,
    ): List<HomeCandidateRow>
}

private const val CANDIDATES_HEAD = """
    WITH feed_top AS (
        SELECT ff.folder_id AS folder_id,
               a.id AS article_id,
               a.title AS title,
               a.hot AS hot,
               a.published_at AS published_at,
               a.is_read AS is_read
        FROM folder_feeds ff
        JOIN folders f ON f.id = ff.folder_id AND f.user_id = :userId
        JOIN LATERAL (
            SELECT a.id, a.title, a.hot, a.published_at,
                   EXISTS (
                       SELECT 1 FROM article_state st
                       WHERE st.article_id = a.id AND st.user_id = :userId AND st.read
                   ) AS is_read
            FROM articles a
            WHERE a.feed_id = ff.feed_id AND a.published_at >= :since
              AND (
                  :unreadOnly = false
                  OR NOT EXISTS (
                      SELECT 1 FROM article_state unread
                      WHERE unread.article_id = a.id AND unread.user_id = :userId AND unread.read
                  )
              )
            ORDER BY """

private const val CANDIDATES_MID = """
            LIMIT :candidateLimit
        ) a ON true
    ), ranked AS (
        SELECT folder_id, article_id, title, hot, published_at, is_read,
               row_number() OVER (PARTITION BY folder_id ORDER BY """

private const val CANDIDATES_TAIL = """) AS rn
        FROM feed_top
    )
    SELECT folder_id AS "folderId", article_id AS "articleId", title, hot,
           published_at AS "publishedAt", is_read AS "wasRead"
    FROM ranked WHERE rn <= :candidateLimit
"""

private const val HOT_FEED_ORDER = "a.hot DESC, a.id"

private const val HOT_FOLDER_ORDER = "hot DESC, article_id"

private const val NEWEST_FEED_ORDER = "a.published_at DESC, a.id"

private const val NEWEST_FOLDER_ORDER = "published_at DESC, article_id"
