package timesupapi.interests

import org.springframework.http.HttpStatus
import timesupapi.platform.ApiException
import timesupapi.platform.domainOf
import timesupapi.platform.safeHttpUrl
import java.net.URI
import java.util.Locale

internal const val INTEREST_REPORT_VERSION = 1
internal const val INTEREST_REPORT_HEADER =
    "kind\tlabel\tkey\tdecision\treason\tweight\thost\tfeedUrl\teditedAt\tlastHitAt\tskippedAt\tskipReason"
private const val MAX_ROWS = 5_000
private const val MAX_LABEL = 255
private const val MAX_KEY = 255
private const val MAX_REASON = 32
private const val MAX_HOST = 255
private const val MAX_FEED_URL = 2_048
private const val MAX_SKIP_REASON = 255

// Postgres timestamptz upper bound, expressed in epoch milliseconds.
private const val MAX_TIMESTAMP_MILLIS = 9_223_372_036_854_775L
private val KINDS = setOf("TOPIC", "ENTITY", "PLACE", "SOURCE")
private val CANDIDATE_DECISIONS = setOf("pending", "skipped")
private val DECISIONS = setOf("accepted", "disabled") + CANDIDATE_DECISIONS
private val CELL_ESCAPE = Regex("\\\\([\\\\tnr])")

/** Validation and text escaping shared by report reads and imports. */
internal object InterestReportSupport {
    fun validate(version: Int, rows: List<InterestReportRow>): List<InterestReportRow> {
        if (version != INTEREST_REPORT_VERSION) invalid("unsupported interest report version")
        if (rows.size > MAX_ROWS) invalid("too many interest report rows")
        val identities = mutableSetOf<Pair<String, String>>()
        return rows.map { row ->
            val normalized = validateRow(row)
            if (!identities.add(normalized.kind to normalized.key)) invalid("duplicate interest report row")
            normalized
        }
    }

    private fun validateRow(row: InterestReportRow): InterestReportRow {
        validateScalars(row)
        val label = FollowImportParser.displayFor(row.label)
        val key = FollowImportParser.keyFor(row.key.ifBlank { label })
        if (label.length > MAX_LABEL || key.length > MAX_KEY) invalid("interest label or key is too long")
        val feedUrl = normalizeFeedUrl(row.feedUrl)
        val host = normalizeHost(row.host) ?: feedUrl?.let(::domainOf)
        if (feedUrl != null && domainOf(feedUrl) != host) invalid("feed URL does not match source host")
        return row.copy(label = label, key = key, host = host, feedUrl = feedUrl)
    }

    private fun validateScalars(row: InterestReportRow) {
        if (row.kind !in KINDS || row.decision !in DECISIONS) invalid("invalid interest kind or decision")
        if (row.kind != InterestKind.SOURCE.name && row.decision in CANDIDATE_DECISIONS) {
            invalid("candidate decisions require a source interest")
        }
        if (row.label.isBlank() || row.reason.length > MAX_REASON) invalid("invalid interest label or reason")
        if (!row.weight.isFinite()) invalid("interest weight must be finite")
        validatePortableState(row)
    }

    private fun validatePortableState(row: InterestReportRow) {
        if (listOf(row.editedAt, row.lastHitAt, row.skippedAt).any {
                it != null &&
                    (it < 0L || it > MAX_TIMESTAMP_MILLIS)
            }
        ) {
            invalid("invalid interest timestamp")
        }
        if (row.skipReason != null && row.skipReason.length > MAX_SKIP_REASON) invalid("invalid skip reason")
    }

    private fun normalizeHost(raw: String?): String? {
        val value = raw?.trim()?.lowercase(Locale.ROOT)?.takeIf { it.isNotEmpty() } ?: return null
        if (value.length > MAX_HOST) invalid("source host is too long")
        val uri = runCatching { URI("https://" + value) }.getOrNull() ?: invalid("invalid source host")
        val host = uri.host ?: invalid("invalid source host")
        if (uri.rawAuthority != value) invalid("invalid source host")
        if (uri.path.isNotEmpty() || uri.query != null || uri.fragment != null) invalid("invalid source host")
        return host.removePrefix("www.")
    }

    private fun normalizeFeedUrl(raw: String?): String? {
        val value = raw?.trim()?.takeIf { it.isNotEmpty() } ?: return null
        if (value.length > MAX_FEED_URL) invalid("feed URL is too long")
        val url = safeHttpUrl(value) ?: invalid("invalid feed URL")
        if (domainOf(url).isEmpty()) invalid("invalid feed URL")
        return url
    }

    fun rowText(row: InterestReportRow): String = listOf(
        cell(row.kind),
        cell(row.label),
        cell(row.key),
        cell(row.decision),
        cell(row.reason),
        row.weight.toString(),
        cell(row.host.orEmpty()),
        cell(row.feedUrl.orEmpty()),
        row.editedAt?.toString().orEmpty(),
        row.lastHitAt?.toString().orEmpty(),
        row.skippedAt?.toString().orEmpty(),
        cell(row.skipReason.orEmpty()),
    ).joinToString("\t")

    fun cell(value: String): String = value
        .replace("\\", "\\\\")
        .replace("\t", "\\t")
        .replace("\n", "\\n")
        .replace("\r", "\\r")

    fun uncell(value: String): String = CELL_ESCAPE.replace(value) { match ->
        when (match.groupValues[1]) {
            "\\" -> "\\"
            "t" -> "\t"
            "n" -> "\n"
            else -> "\r"
        }
    }

    private fun invalid(message: String): Nothing = throw ApiException(HttpStatus.BAD_REQUEST, message)
}
