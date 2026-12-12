package timesupapi.webhooks

import org.springframework.web.bind.annotation.DeleteMapping
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PatchMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RestController
import timesupapi.feeds.OkBody
import timesupapi.platform.IdentityUser
import java.util.UUID

@RestController
class WebhooksController(private val user: IdentityUser, private val service: WebhooksService) {
    @GetMapping("/webhooks", headers = ["X-Api-Version=1"])
    fun list(): List<WebhookJson> = service.list(user.id)

    @PostMapping("/webhooks", headers = ["X-Api-Version=1"])
    fun create(@RequestBody body: CreateWebhookBody): WebhookCreatedJson = service.create(user.id, body)

    @PatchMapping("/webhooks/{id}", headers = ["X-Api-Version=1"])
    fun update(@PathVariable id: UUID, @RequestBody body: UpdateWebhookBody): WebhookJson =
        service.update(user.id, id, body)

    @DeleteMapping("/webhooks/{id}", headers = ["X-Api-Version=1"])
    fun delete(@PathVariable id: UUID): OkBody {
        service.delete(user.id, id)
        return OkBody()
    }

    @GetMapping("/webhooks/{id}/deliveries", headers = ["X-Api-Version=1"])
    fun deliveries(@PathVariable id: UUID): List<WebhookDeliveryJson> = service.deliveryLog(user.id, id)
}
