package timesupapi.newsletter

/** Minimal RFC822/MIME reader for inbound newsletter mail: headers, one level
 *  of multipart nesting, base64 and quoted-printable bodies. UTF-8 biased. */
object MimeParse {
    fun parse(raw: String): InboundMail {
        val mail = MailAccumulator()
        collect(splitHeadBody(raw), mail)
        return mail.toInbound()
    }
}

internal class MailAccumulator {
    var fromAddress: String = ""
    var fromName: String? = null
    var subject: String = ""
    var messageId: String? = null
    var dateEpochMs: Long? = null
    var textBody: String? = null
    var htmlBody: String? = null
    var webUrl: String? = null

    fun toInbound(): InboundMail = InboundMail(
        fromAddress = fromAddress,
        fromName = fromName,
        subject = subject,
        messageId = messageId,
        dateEpochMs = dateEpochMs,
        textBody = textBody,
        htmlBody = htmlBody,
        webUrl = webUrl,
    )
}

internal data class Part(val headers: Map<String, String>, val body: String)

internal fun splitHeadBody(raw: String): Part {
    val normalized = raw.replace("\r\n", "\n")
    val splitAt = normalized.indexOf("\n\n")
    if (splitAt < 0) return Part(parseHeaders(normalized), "")
    val head = normalized.substring(0, splitAt)
    val body = normalized.substring(splitAt + 2)
    return Part(parseHeaders(head), body)
}

private fun parseHeaders(head: String): Map<String, String> {
    val out = linkedMapOf<String, String>()
    var current: String? = null
    for (line in head.split("\n")) {
        val colon = line.indexOf(':')
        val continuation = line.startsWith(" ") || line.startsWith("\t")
        if (continuation) {
            val key = current
            if (key != null) out[key] = (out[key] ?: "") + " " + line.trim()
        } else if (colon > 0) {
            val key = line.substring(0, colon).trim().lowercase()
            current = key
            out[key] = line.substring(colon + 1).trim()
        } else {
            current = null
        }
    }
    return out
}

private fun collect(part: Part, mail: MailAccumulator) {
    applyHeaders(part.headers, mail)
    val type = mainType(part.headers["content-type"])
    if (type.startsWith("multipart/")) {
        val boundary = boundaryOf(part.headers["content-type"].orEmpty())
        if (boundary.isNotEmpty()) {
            splitParts(part.body, boundary).forEach { collect(it, mail) }
            return
        }
    }
    collectBody(part, mail, type)
}

private fun applyHeaders(headers: Map<String, String>, mail: MailAccumulator) {
    if (mail.fromAddress.isEmpty()) {
        val from = parseFrom(headers["from"].orEmpty())
        mail.fromAddress = from.second
        mail.fromName = from.first
    }
    if (mail.subject.isEmpty()) mail.subject = headers["subject"].orEmpty().trim()
    if (mail.messageId == null) mail.messageId = headers["message-id"]?.trim()?.trim('<', '>')
    if (mail.dateEpochMs == null) mail.dateEpochMs = headers["date"]?.let { parseMailDate(it) }
    if (mail.webUrl == null) mail.webUrl = firstHttpUrl(headers["list-unsubscribe"].orEmpty())
}

private fun collectBody(part: Part, mail: MailAccumulator, type: String) {
    val decoded = decodeBody(part)
    if (type == "text/html" && mail.htmlBody == null) mail.htmlBody = decoded
    if (type == "text/plain" && mail.textBody == null) mail.textBody = decoded
    val knownText = type == "text/html" || type == "text/plain"
    if (!knownText && mail.textBody == null && decoded.isNotBlank()) mail.textBody = decoded
}

private fun mainType(contentType: String?): String {
    if (contentType.isNullOrBlank()) return "text/plain"
    return contentType.substringBefore(';').trim().lowercase()
}
