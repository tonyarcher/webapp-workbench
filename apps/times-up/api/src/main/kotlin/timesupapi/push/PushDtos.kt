package timesupapi.push

data class PushSubscriptionBody(val endpoint: String? = null, val p256dh: String? = null, val auth: String? = null)

data class VapidPublicKeyJson(val publicKey: String)

data class PushTestJson(val sent: Int)
