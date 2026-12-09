package timesupapi.websub

import org.springframework.stereotype.Service
import timesupapi.webhooks.WebhookSender
import java.net.URLEncoder

/** Hub subscribe/unsubscribe over the pinned webhook sender. Secrets stay in the form body. */
@Service
class WebsubHubClient(private val sender: WebhookSender) {
    fun subscribe(hubUrl: String, topic: String, callback: String, secret: String, leaseSeconds: Long): Int =
        sender.postForm(hubUrl, form(subscribeFields(topic, callback, secret, leaseSeconds)))

    fun unsubscribe(hubUrl: String, topic: String, callback: String): Int =
        sender.postForm(hubUrl, form(unsubscribeFields(topic, callback)))

    private fun subscribeFields(topic: String, callback: String, secret: String, lease: Long): Map<String, String> =
        mapOf(
            "hub.mode" to "subscribe",
            "hub.topic" to topic,
            "hub.callback" to callback,
            "hub.secret" to secret,
            "hub.lease_seconds" to lease.toString(),
        )

    private fun unsubscribeFields(topic: String, callback: String): Map<String, String> = mapOf(
        "hub.mode" to "unsubscribe",
        "hub.topic" to topic,
        "hub.callback" to callback,
    )
}

internal fun form(fields: Map<String, String>): String = fields.entries.joinToString("&") {
    "${encode(it.key)}=${encode(it.value)}"
}

private fun encode(value: String): String = URLEncoder.encode(value, Charsets.UTF_8)
