package timesupapi.newsletter

import timesupapi.feeds.ParsedItem
import timesupapi.platform.safeHttpUrl
import timesupapi.platform.sanitizeHtml
import timesupapi.platform.stripHtml
import java.security.MessageDigest

private const val SUMMARY_CHARS = 500
private const val GUID_PREFIX = "newsletter:"

/** InboundMail -> ParsedItem: canonical web-view link, sanitized HTML body,
 *  stable guid (Message-ID when present, else a content hash). */
internal fun mailToItem(mail: InboundMail, nowMs: Long): ParsedItem {
    val html = htmlBodyOf(mail)
    val summary = summaryOf(mail, html)
    val item = ParsedItem(
        guid = guidOf(mail),
        title = mail.subject.trim().ifEmpty { "(untitled newsletter)" },
        published = mail.dateEpochMs ?: nowMs,
        link = mail.webUrl?.let { safeHttpUrl(it) },
        author = (mail.fromName ?: mail.fromAddress).ifBlank { null },
        summary = summary,
        content = html,
        media = firstImageOf(html),
    )
    return item
}

private fun htmlBodyOf(mail: InboundMail): String? {
    val html = mail.htmlBody
    if (!html.isNullOrBlank()) return sanitizeHtml(html)
    val text = mail.textBody
    if (text.isNullOrBlank()) return null
    return textToHtml(text)
}

private fun summaryOf(mail: InboundMail, html: String?): String? {
    val plain = stripHtml(html ?: mail.textBody.orEmpty())
    return plain.take(SUMMARY_CHARS).ifEmpty { null }
}

private fun firstImageOf(html: String?): String? {
    if (html.isNullOrBlank()) return null
    val imgAt = html.indexOf("<img")
    if (imgAt < 0) return null
    val srcAt = html.indexOf("src=", imgAt)
    if (srcAt < 0) return null
    val quoteAt = html.indexOf('"', srcAt)
    if (quoteAt < 0) return null
    val endAt = html.indexOf('"', quoteAt + 1)
    if (endAt < 0) return null
    return safeHttpUrl(html.substring(quoteAt + 1, endAt))
}

private fun guidOf(mail: InboundMail): String {
    val messageId = mail.messageId?.trim()
    if (!messageId.isNullOrEmpty()) return GUID_PREFIX + messageId
    val material = listOf(
        mail.fromAddress.lowercase(),
        mail.subject.trim(),
        (mail.dateEpochMs ?: 0).toString(),
        (mail.htmlBody ?: mail.textBody.orEmpty()).take(4096),
    ).joinToString("|")
    return GUID_PREFIX + sha256Hex(material)
}

internal fun sha256Hex(text: String): String {
    val digest = MessageDigest.getInstance("SHA-256").digest(text.toByteArray(Charsets.UTF_8))
    return digest.joinToString("") { "%02x".format(it) }
}

private fun textToHtml(text: String): String {
    val escaped = text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
    return escaped.split("\n\n").joinToString("") { "<p>${it.replace("\n", "<br>")}</p>" }
}
