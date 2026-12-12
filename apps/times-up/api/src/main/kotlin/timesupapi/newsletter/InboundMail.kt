package timesupapi.newsletter

/** One normalized inbound email, from the JSON webhook shape or raw MIME. */
data class InboundMail(
    val fromAddress: String = "",
    val fromName: String? = null,
    val subject: String = "",
    val messageId: String? = null,
    val dateEpochMs: Long? = null,
    val textBody: String? = null,
    val htmlBody: String? = null,
    val webUrl: String? = null,
)

/** JSON body from an email provider inbound webhook (forwarding rule target). */
data class InboundMailBody(
    val fromAddress: String = "",
    val fromName: String? = null,
    val subject: String = "",
    val messageId: String? = null,
    val date: String? = null,
    val textBody: String? = null,
    val htmlBody: String? = null,
    val webUrl: String? = null,
)

fun InboundMailBody.toMail(): InboundMail {
    val parsedDate = date?.let { parseMailDate(it) }
    return InboundMail(
        fromAddress = fromAddress,
        fromName = fromName,
        subject = subject,
        messageId = messageId,
        dateEpochMs = parsedDate,
        textBody = textBody,
        htmlBody = htmlBody,
        webUrl = webUrl,
    )
}
