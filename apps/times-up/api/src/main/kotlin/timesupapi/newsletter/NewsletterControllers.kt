package timesupapi.newsletter

import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RestController
import timesupapi.platform.IdentityUser
import java.util.UUID

/** Authenticated address/sender management. Data routes are versioned. */
@RestController
class NewsletterManageController(
    private val user: IdentityUser,
    private val service: NewsletterService,
    private val addressService: NewsletterAddressService,
) {
    @GetMapping("/newsletter/address", headers = ["X-Api-Version=1"])
    fun address(): NewsletterAddressJson = addressService.addressFor(user.id)

    @PostMapping("/newsletter/address/regenerate", headers = ["X-Api-Version=1"])
    fun regenerate(): NewsletterAddressJson = addressService.regenerate(user.id)

    @PostMapping("/newsletter/address/disable", headers = ["X-Api-Version=1"])
    fun disable() {
        addressService.disable(user.id)
    }

    @GetMapping("/newsletter/senders", headers = ["X-Api-Version=1"])
    fun senders(): List<NewsletterSenderJson> = service.sendersFor(user.id)

    @PostMapping("/newsletter/senders/{id}/approve", headers = ["X-Api-Version=1"])
    fun approve(@PathVariable id: String) {
        service.approve(user.id, parseSenderId(id))
    }

    @PostMapping("/newsletter/senders/{id}/block", headers = ["X-Api-Version=1"])
    fun block(@PathVariable id: String) {
        service.block(user.id, parseSenderId(id))
    }
}

/**
 * Public receive surface, documented in the api AGENTS.md: the per-user
 * token in the path is the capability (hashed at rest, revocable). Providers
 * forward mail here via a forwarding rule or inbound webhook; browsers and
 * the app never call this. Sustained abuse is capped per token per hour.
 */
@RestController
class NewsletterInboundController(
    private val service: NewsletterService,
    private val mapper: com.fasterxml.jackson.databind.ObjectMapper,
) {
    @PostMapping("/newsletter/inbound/{token}", consumes = ["application/json"])
    fun json(@PathVariable token: String, @RequestBody raw: String): InboundResult {
        checkBodySize(raw)
        val body = try {
            mapper.readValue(raw, InboundMailBody::class.java)
        } catch (_: com.fasterxml.jackson.core.JsonProcessingException) {
            throw timesupapi.platform.ApiException(
                org.springframework.http.HttpStatus.BAD_REQUEST,
                "Invalid JSON",
            )
        }
        return service.receive(token, body.toMail())
    }

    @PostMapping("/newsletter/inbound/{token}", consumes = ["message/rfc822", "text/plain"])
    fun raw(@PathVariable token: String, @RequestBody raw: String): InboundResult {
        checkBodySize(raw)
        return service.receive(token, MimeParse.parse(raw))
    }
}

/** Reject oversize bodies before any parsing work on this public surface. */
private fun checkBodySize(raw: String) {
    if (raw.length > MAX_INBOUND_BODY_CHARS) {
        throw timesupapi.platform.ApiException(
            org.springframework.http.HttpStatusCode.valueOf(HTTP_TOO_LARGE),
            "email too large",
        )
    }
}

private const val HTTP_TOO_LARGE = 413
private const val MAX_INBOUND_BODY_CHARS = 2_000_000

private fun parseSenderId(raw: String): UUID = try {
    UUID.fromString(raw)
} catch (_: IllegalArgumentException) {
    throw timesupapi.platform.ApiException(org.springframework.http.HttpStatus.BAD_REQUEST, "invalid sender id")
}
