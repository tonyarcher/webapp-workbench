package timesupapi.newsletter

import java.nio.charset.Charset
import java.time.format.DateTimeFormatter
import java.util.Base64

private const val QP_HEX_LEN = 2

internal fun decodeBody(part: Part): String {
    val encoding = part.headers["content-transfer-encoding"]?.lowercase().orEmpty()
    val charset = charsetOf(part.headers["content-type"].orEmpty())
    val bytes = when (encoding) {
        "base64" -> decodeBase64(part.body)
        "quoted-printable" -> decodeQuotedPrintable(part.body)
        else -> part.body.toByteArray(charset)
    }
    return bytes.toString(charset)
}

private fun decodeBase64(body: String): ByteArray = try {
    Base64.getMimeDecoder().decode(body)
} catch (_: IllegalArgumentException) {
    ByteArray(0)
}

private fun decodeQuotedPrintable(body: String): ByteArray {
    val out = mutableListOf<Byte>()
    var i = 0
    while (i < body.length) {
        val step = qpStep(body, i)
        if (step.first != null) out.add(step.first!!)
        i += step.second
    }
    return out.toByteArray()
}

/** One quoted-printable step: decoded byte (null for a soft break) + advance. */
private fun qpStep(body: String, i: Int): Pair<Byte?, Int> {
    val ch = body[i]
    if (ch != '=') return ch.code.toByte() to 1
    if (i + 1 < body.length && body[i + 1] == '\n') return null to 2
    if (i + QP_HEX_LEN < body.length) {
        val parsed = body.substring(i + 1, i + 1 + QP_HEX_LEN).toIntOrNull(16)
        if (parsed != null) return parsed.toByte() to (QP_HEX_LEN + 1)
    }
    return ch.code.toByte() to 1
}

internal fun splitParts(body: String, boundary: String): List<Part> {
    val marker = "--$boundary"
    return body.split(marker).drop(1).mapNotNull { chunk ->
        val cleaned = chunk.removePrefix("--").trimEnd('\n', '\r')
        if (cleaned.startsWith("--") || cleaned.isBlank()) null else splitHeadBody(cleaned)
    }
}

internal fun boundaryOf(contentType: String): String {
    val match = Regex("""boundary="?([^";]+)"?""", RegexOption.IGNORE_CASE).find(contentType)
    return match?.groupValues?.get(1)?.trim().orEmpty()
}

private fun charsetOf(contentType: String): Charset {
    val match = Regex("""charset="?([^";]+)"?""", RegexOption.IGNORE_CASE).find(contentType)
    val name = match?.groupValues?.get(1)?.trim()
    return runCatching { Charset.forName(name) }.getOrDefault(Charsets.UTF_8)
}

internal fun parseFrom(raw: String): Pair<String?, String> {
    val lt = raw.indexOf('<')
    val gt = raw.indexOf('>', lt)
    if (lt < 0 || gt < 0) return null to raw.trim()
    val name = raw.substring(0, lt).trim().trim('"').trim().ifEmpty { null }
    val address = raw.substring(lt + 1, gt).trim()
    return name to address
}

internal fun firstHttpUrl(raw: String): String? {
    val match = Regex("""https?://[^\s<>]+""").find(raw)
    return match?.value?.trimEnd(',', ';')
}

internal fun parseMailDate(raw: String): Long? {
    val parsed = runCatching {
        val odt = java.time.OffsetDateTime.parse(raw.trim(), DateTimeFormatter.RFC_1123_DATE_TIME)
        odt.toInstant().toEpochMilli()
    }
    return parsed.getOrNull()
}
