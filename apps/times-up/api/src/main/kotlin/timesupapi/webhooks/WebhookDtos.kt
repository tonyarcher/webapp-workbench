package timesupapi.webhooks

data class CreateWebhookBody(
    val url: String = "",
    val events: List<String>? = null,
    val boardId: String? = null,
    val secret: String? = null,
)

data class UpdateWebhookBody(
    val url: String? = null,
    val events: List<String>? = null,
    val boardId: String? = null,
    val enabled: Boolean? = null,
)

data class WebhookJson(
    val id: String,
    val url: String,
    val events: List<String>,
    val boardId: String?,
    val enabled: Boolean,
    val createdAt: Long,
)

data class WebhookCreatedJson(val webhook: WebhookJson, val secret: String)

data class WebhookDeliveryJson(
    val id: String,
    val webhookId: String,
    val event: String,
    val statusCode: Int?,
    val attempts: Int,
    val delivered: Boolean,
    val lastError: String?,
    val nextRetryAt: Long?,
    val createdAt: Long,
)
