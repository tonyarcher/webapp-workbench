package eightballapi.web

import eightballapi.wire.SiloSignalService
import eightballapi.wire.WireSignal
import org.springframework.http.HttpStatus
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RestController
import java.util.Locale

data class WireSignalsBody(val signals: List<WireSignalInput>)

data class WireSignalInput(val kind: String = "", val key: String = "", val action: String = "")

data class WireSignalsResponse(val accepted: Int, val forwarded: Boolean)

private const val MAX_SIGNALS = 12
private const val MAX_KEY_LENGTH = 128
private val ALLOWED_KINDS = setOf("hashtag", "domain", "instance", "group", "author", "keyword")
private val ALLOWED_ACTIONS = setOf("more", "less", "mute", "open", "dismiss")

/**
 * Bounded cursor/keyword interest signals from Sloup. The user identity comes
 * from the validated JWT; Silo receives the derived user id and service token
 * server-side. Signals are best-effort: Silo unavailability never breaks reading.
 */
@RestController
@RequestMapping("/api/v1", headers = ["X-Api-Version=1"])
class WireSignalsController(private val identity: IdentityUser, private val signals: SiloSignalService) {
    @PostMapping("/wire/signals")
    fun submit(@RequestBody body: WireSignalsBody): WireSignalsResponse {
        if (body.signals.isEmpty() || body.signals.size > MAX_SIGNALS) {
            throw ApiException(HttpStatus.BAD_REQUEST, "signals must contain 1-$MAX_SIGNALS items")
        }
        val cleaned = body.signals.map(::validateSignal)
        val forwarded = if (signals.enabled) {
            runCatching { signals.send(identity.id, cleaned) }.isSuccess
        } else {
            false
        }
        return WireSignalsResponse(cleaned.size, forwarded)
    }

    private fun validateSignal(input: WireSignalInput): WireSignal {
        val kind = input.kind.trim().lowercase(Locale.ROOT)
        val key = input.key.trim().lowercase(Locale.ROOT).removePrefix("#")
        val action = input.action.trim().lowercase(Locale.ROOT)
        val validKind = kind in ALLOWED_KINDS
        val validKey = key.isNotEmpty() && key.length <= MAX_KEY_LENGTH
        val validAction = action in ALLOWED_ACTIONS
        if (!validKind || !validKey || !validAction) {
            throw ApiException(HttpStatus.BAD_REQUEST, "invalid signal")
        }
        return WireSignal(kind, key, action)
    }
}
