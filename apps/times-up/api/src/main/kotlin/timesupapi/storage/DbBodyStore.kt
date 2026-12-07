package timesupapi.storage
import timesupapi.articles.ArticleRepo
import timesupapi.platform.stripHtml
import timesupapi.storage.ArticleBodyEntity
import timesupapi.storage.ArticleBodyRepo
import java.security.MessageDigest

/**
 * Bodies live in `article_bodies`; cold bodies are offloaded to the object
 * store. Objects are gzip and are read back through [GzipTextCodec], so rows
 * written before compression existed still decode.
 */
class DbBodyStore(
    private val articles: ArticleRepo,
    private val bodies: ArticleBodyRepo,
    private val objectClient: BodyObjectClient = NoopBodyObjectClient(),
    private val objectConfig: BodyObjectStoreConfig = BodyObjectStoreConfig(),
    private val codec: TextCodec = GzipTextCodec,
) : BodyStore {
    override fun get(articleId: String): String? {
        val row = bodies.findById(articleId).orElse(null) ?: return null
        val key = row.storageKey
        if (!key.isNullOrBlank() && objectConfig.enabled()) {
            val text = runCatching { objectClient.get(key) }.getOrNull()?.let(codec::decode)
            if (!text.isNullOrBlank()) return text
        }
        return row.contentHtml?.takeIf { it.isNotBlank() }
    }

    override fun getRaw(articleId: String): StoredText? {
        val row = bodies.findById(articleId).orElse(null) ?: return null
        val key = row.storageKey
        if (!key.isNullOrBlank() && objectConfig.enabled()) {
            val bytes = runCatching { objectClient.get(key) }.getOrNull()
            if (bytes != null && bytes.isNotEmpty()) return StoredText(bytes, codec.isGzip(bytes))
        }
        val html = row.contentHtml?.takeIf { it.isNotBlank() } ?: return null
        return StoredText(codec.encode(html), true)
    }

    override fun put(articleId: String, html: String) {
        // A blank body is indistinguishable from no body, and storing one adds
        // a row plus its foreign-key index entry for every link-only item.
        if (html.isBlank()) return
        if (!articles.existsById(articleId)) return
        // Writes stay local and transactional. The scheduled offload job moves
        // cold bodies to the object store without holding ingest transactions
        // open across network calls.
        bodies.save(ArticleBodyEntity(articleId = articleId, contentHtml = html))
        articles.setBodyWords(articleId, wordCount(html))
    }

    internal fun wordCount(html: String): Int {
        var words = 0
        var inWord = false
        for (c in stripHtml(html)) {
            // Char.isWhitespace excludes NBSP on the JVM; isSpaceChar covers
            // unicode separators, so both count as word breaks here.
            val separator = c.isWhitespace() || java.lang.Character.isSpaceChar(c)
            if (!separator && !inWord) {
                words++
                inWord = true
            } else if (separator) {
                inWord = false
            }
        }
        return words
    }

    /**
     * Keyed by the hash of the *uncompressed* text so the same body keeps one
     * key whether it was stored compressed or not.
     */
    internal fun objectKey(bytes: ByteArray): String {
        val digest = MessageDigest.getInstance("SHA-256").digest(bytes)
        val hex = digest.joinToString("") { "%02x".format(it) }
        val prefix = objectConfig.prefix.trim('/')
        return if (prefix.isBlank()) "$hex.html.gz" else "$prefix/$hex.html.gz"
    }
}
