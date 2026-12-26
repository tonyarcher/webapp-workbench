package userapi.web

import com.fasterxml.jackson.annotation.JsonProperty
import jakarta.servlet.http.HttpServletRequest
import jakarta.servlet.http.HttpServletResponse
import jakarta.validation.Valid
import jakarta.validation.constraints.Size
import org.springframework.http.HttpStatus
import org.springframework.http.ResponseEntity
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RequestParam
import org.springframework.web.bind.annotation.RestController
import userapi.Settings
import userapi.accounts.AccountServices
import userapi.accounts.FediverseException
import userapi.accounts.FediverseSignIn
import userapi.domain.safeReturnPath
import java.net.URI
import java.net.URLEncoder

data class FediverseStartBody(
    @field:Size(max = 253) val host: String = "",
    @field:Size(max = 1024) @param:JsonProperty("return") val returnPath: String? = null,
)

data class FediverseConfigBody(val enabled: Boolean)

data class FediverseStartResultBody(val authorizeUrl: String)

/**
 * Sign in with a Mastodon-compatible fediverse account.
 *
 * `user-api` stays the only issuer. The instance is validated once and
 * forgotten; no token material reaches the browser. `POST /start` is a versioned
 * JSON call with CSRF; `GET /callback` is a browser navigation back from the
 * instance (unversioned, SameSite=Lax), which 302s to the app.
 */
@RestController
@RequestMapping("/external/fediverse")
class FediverseController(private val accounts: AccountServices, private val settings: Settings) {
    private val enabled: Boolean
        get() = settings.fediverseLoginEnabled && accounts.fediverse != null

    @GetMapping("/config", headers = ["X-Api-Version=1"])
    fun config(): FediverseConfigBody = FediverseConfigBody(enabled = enabled)

    @PostMapping("/start", headers = ["X-Api-Version=1"])
    fun start(@RequestBody @Valid body: FediverseStartBody, request: HttpServletRequest): FediverseStartResultBody {
        val service = accounts.fediverse
        if (!enabled ||
            service == null
        ) {
            throw ApiException(HttpStatus.NOT_FOUND, "not_found", "fediverse login unavailable")
        }
        checkRate(accounts, "fediverse", request)
        return try {
            val result = service.start(body.host, safeReturnPath(body.returnPath))
            FediverseStartResultBody(authorizeUrl = result.authorizeUrl)
        } catch (e: FediverseException) {
            throw ApiException(HttpStatus.BAD_REQUEST, e.code, "fediverse sign-in could not start", e)
        }
    }

    @GetMapping("/callback")
    fun callback(
        @RequestParam(required = false) code: String?,
        @RequestParam(required = false) state: String?,
        @RequestParam(required = false) error: String?,
        request: HttpServletRequest,
        response: HttpServletResponse,
    ): ResponseEntity<Void> {
        val service = accounts.fediverse
        if (!enabled || service == null) return redirect(appUrl(query("fediverse_error=disabled"), null))
        val store = requireStore(accounts)
        return try {
            when (val result = service.finish(state, code, error)) {
                is FediverseSignIn.SignedIn -> {
                    issueSession(response, settings, store, accounts, result.userId)
                    issueCsrf(request, response, settings)
                    // No return path means the sign-in started at the accounts
                    // page itself: land back there, not on the gateway root.
                    redirect(safeReturnPath(result.returnPath) ?: settings.loginPath)
                }

                is FediverseSignIn.NeedsTotp -> {
                    startTotpChallenge(response, settings, accounts, result.userId)
                    redirect(appUrl(query("fediverse_totp=1"), safeReturnPath(result.returnPath)))
                }
            }
        } catch (e: FediverseException) {
            redirect(appUrl(query("fediverse_error=" + e.code), null))
        }
    }

    /** Fixed error keys; nothing from the instance or the request is reflected. */
    private fun appUrl(query: String, returnPath: String?): String {
        val base = settings.loginPath.trimEnd('/')
        val withReturn = if (returnPath.isNullOrBlank()) "" else "&return=" + enc(returnPath)
        return "$base/?$query$withReturn"
    }

    private fun query(raw: String): String = raw // already a fixed literal key=value

    private fun enc(value: String): String = URLEncoder.encode(value, Charsets.UTF_8)

    private fun redirect(location: String): ResponseEntity<Void> =
        ResponseEntity.status(HttpStatus.FOUND).location(URI.create(location)).build()
}
