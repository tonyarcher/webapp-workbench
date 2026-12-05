package timesupapi.push
import org.springframework.http.HttpStatus
import org.springframework.web.bind.annotation.DeleteMapping
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RestController
import timesupapi.feeds.OkBody
import timesupapi.platform.ApiException
import timesupapi.platform.IdentityUser

@RestController
class PushController(
    private val user: IdentityUser,
    private val vapid: VapidSettings,
    private val subscriptionsService: PushSubscriptionService,
    private val subscriptions: PushSubscriptionRepo,
    private val sender: PushSender,
    private val mapper: com.fasterxml.jackson.databind.ObjectMapper,
) {
    @GetMapping("/push/vapid-public-key", headers = ["X-Api-Version=1"])
    fun vapidPublicKey(): VapidPublicKeyJson {
        if (!vapid.enabled) throw ApiException(HttpStatus.NOT_FOUND, "push is not configured")
        return VapidPublicKeyJson(vapid.publicKey)
    }

    @PostMapping("/push/subscriptions", headers = ["X-Api-Version=1"])
    fun subscribe(@RequestBody body: PushSubscriptionBody): OkBody {
        subscriptionsService.register(user.id, body)
        return OkBody()
    }

    @DeleteMapping("/push/subscriptions", headers = ["X-Api-Version=1"])
    fun unsubscribe(@RequestBody body: PushSubscriptionBody): OkBody {
        subscriptionsService.remove(user.id, body)
        return OkBody()
    }

    @PostMapping("/push/test", headers = ["X-Api-Version=1"])
    fun test(): PushTestJson {
        val payload = PushPayloads.test(mapper)
        var sent = 0
        for (sub in subscriptions.findByUserId(user.id)) {
            when (sender.send(sub, payload)) {
                PushSendResult.SENT -> sent++
                PushSendResult.GONE -> subscriptions.delete(sub)
                PushSendResult.FAILED -> Unit
            }
        }
        return PushTestJson(sent)
    }
}
