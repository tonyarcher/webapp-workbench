package timesupapi.numbers
import java.math.BigDecimal

/** One parsed figure: raw match, normalized value, and canonical unit. */
data class ParsedNumber(val raw: String, val value: Double, val unit: String, val normalized: String)

/**
 * Deterministic figure extraction from a provenance sentence. A match
 * needs a currency prefix or a unit/scale suffix — bare numbers are not
 * figures worth receipts. Scale words multiply into the normalized value
 * so '$1.2 billion' and '$1,200 million' compare equal.
 */
object NumberParser {
    private val FIGURE = Regex(
        """(\$|€|£|USD|EUR|GBP)?\s*(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)\s*(%|percent|million|billion|trillion|thousand|points?|years?|days?)?""",
        RegexOption.IGNORE_CASE,
    )

    private val CURRENCIES = mapOf(
        "$" to "USD",
        "USD" to "USD",
        "€" to "EUR",
        "EUR" to "EUR",
        "£" to "GBP",
        "GBP" to "GBP",
    )

    private val SCALES = mapOf(
        "thousand" to BigDecimal("1000"),
        "million" to BigDecimal("1000000"),
        "billion" to BigDecimal("1000000000"),
        "trillion" to BigDecimal("1000000000000"),
    )

    fun parse(sentence: String): List<ParsedNumber> {
        val seen = mutableSetOf<String>()
        val out = mutableListOf<ParsedNumber>()
        for (match in FIGURE.findAll(sentence)) {
            val parsed = toParsed(match) ?: continue
            if (seen.add(parsed.normalized + "|" + parsed.unit)) out.add(parsed)
        }
        return out
    }

    private fun toParsed(match: MatchResult): ParsedNumber? {
        val (currency, digits, suffix) = match.destructured
        val hasUnit = suffix.isNotBlank() || currency.isNotBlank()
        if (!hasUnit) return null
        val base = BigDecimal(digits.replace(",", ""))
        val scale = SCALES[suffix.lowercase()] ?: BigDecimal.ONE
        val normalized = base.multiply(scale).stripTrailingZeros().toPlainString()
        return ParsedNumber(
            raw = match.value.trim(),
            value = normalized.toDouble(),
            unit = canonicalUnit(currency, suffix),
            normalized = normalized,
        )
    }

    private fun canonicalUnit(currency: String, suffix: String): String {
        val cur = CURRENCIES[currency.trim()] ?: currency.trim().uppercase().takeIf { currency.isNotBlank() }
        if (cur != null) return cur
        val lower = suffix.lowercase()
        return when {
            lower == "%" || lower == "percent" -> "%"
            lower in SCALES -> ""
            lower == "points" -> "point"
            lower == "years" -> "year"
            lower == "days" -> "day"
            else -> lower
        }
    }
}
