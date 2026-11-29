package timesupapi.interests

import java.text.Normalizer
import java.util.Locale
import java.util.UUID

private const val MAX_LINE = 200
private const val MAX_BATCH = 5000
private const val TOP_N = 10
private const val QUARANTINE_CAP = 20
private const val QUARANTINE_LABEL_LEN = 80

data class ParsedLabel(val display: String, val key: String, val count: Int)

data class QuarantinedLabel(val label: String, val reason: String)

data class ImportReport(
    val count: Int,
    val unique: Int,
    val duplicates: Int,
    val quarantined: Int,
    val top: List<String>,
    val quarantinedLabels: List<String>,
    val quarantinedRows: List<QuarantinedLabel>,
)

data class ImportResult(
    val fingerprint: String,
    val topics: ImportReport,
    val sources: ImportReport,
    val applied: Boolean = false,
    val batchId: UUID? = null,
)

object FollowImportParser {
    fun parse(text: String): Pair<ImportReport, List<ParsedLabel>> {
        val lines = text.lines().take(MAX_BATCH)
        val seen = linkedMapOf<String, ParsedLabel>()
        val quarantined = mutableListOf<QuarantinedLabel>()
        var duplicates = 0
        for (raw in lines) {
            processLine(normalize(raw), seen, quarantined) { duplicates++ }
        }
        val top = seen.values.sortedByDescending { it.count }.take(TOP_N).map { it.display }
        val report = buildReport(lines, seen, quarantined, duplicates, top)
        return report to seen.values.toList()
    }

    private fun processLine(
        norm: String,
        seen: LinkedHashMap<String, ParsedLabel>,
        quarantined: MutableList<QuarantinedLabel>,
        onDuplicate: () -> Unit,
    ) {
        if (norm.isEmpty()) return
        if (norm.length > MAX_LINE) {
            quarantined.add(QuarantinedLabel(norm.take(QUARANTINE_LABEL_LEN), "Line exceeds $MAX_LINE characters."))
            return
        }
        if (norm.contains("http://", ignoreCase = true) || norm.contains("https://", ignoreCase = true)) {
            quarantined.add(QuarantinedLabel(norm, "URLs are not follow labels."))
            return
        }
        if (norm.all { it.isDigit() || it.isWhitespace() }) {
            quarantined.add(QuarantinedLabel(norm, "Digits-only labels are not useful follows."))
            return
        }
        val key = casefold(norm)
        val existing = seen[key]
        if (existing != null) {
            seen[key] = existing.copy(count = existing.count + 1)
            onDuplicate()
        } else {
            seen[key] = ParsedLabel(norm, key, 1)
        }
    }

    private fun buildReport(
        lines: List<String>,
        seen: LinkedHashMap<String, ParsedLabel>,
        quarantined: List<QuarantinedLabel>,
        duplicates: Int,
        top: List<String>,
    ): ImportReport = ImportReport(
        count = lines.count { it.trim().isNotEmpty() },
        unique = seen.size,
        duplicates = duplicates,
        quarantined = quarantined.size,
        top = top,
        quarantinedLabels = quarantined.take(QUARANTINE_CAP).map { it.label },
        quarantinedRows = quarantined.take(QUARANTINE_CAP),
    )

    internal fun displayFor(raw: String): String = normalize(raw)

    internal fun keyFor(raw: String): String = casefold(normalize(raw))

    private fun normalize(raw: String): String =
        Normalizer.normalize(raw, Normalizer.Form.NFKC).trim().replace(Regex("\\s+"), " ")

    /** Unicode lowercase plus the common full-casefold expansion; keys stay stable across exports. */
    private fun casefold(value: String): String =
        Normalizer.normalize(value, Normalizer.Form.NFKC).lowercase(Locale.ROOT).replace("ß", "ss")
}
