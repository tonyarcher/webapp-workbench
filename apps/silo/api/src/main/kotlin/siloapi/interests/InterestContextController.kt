package siloapi.interests

import org.springframework.http.HttpStatus
import org.springframework.web.bind.annotation.DeleteMapping
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PutMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestHeader
import org.springframework.web.bind.annotation.RestController
import siloapi.imports.TokenGuard
import siloapi.web.ApiException
import java.util.UUID

private const val TOKEN_HEADER = "X-Silo-Token"

@RestController
class InterestContextController(
    private val contexts: InterestContextService,
    private val currentUserId: () -> UUID = { CurrentUser.requireId() },
    private val configuredToken: () -> String = { System.getenv("SILO_TOKEN").orEmpty() },
) {
    @GetMapping("/users/me/interest-context", headers = ["X-Api-Version=1"])
    fun mine(): InterestContext = contexts.contextFor(currentUserId())

    @GetMapping("/internal/users/{userId}/interest-context")
    fun exportOne(
        @PathVariable userId: String,
        @RequestHeader(value = TOKEN_HEADER, required = false) token: String?,
    ): InterestContext {
        TokenGuard.requireAny(token, configuredToken(), System.getenv("SILO_READ_TOKEN").orEmpty())
        return contexts.exportFor(parseUserId(userId))
    }

    @DeleteMapping("/internal/users/{userId}/interest-context")
    fun deleteOne(
        @PathVariable userId: String,
        @RequestHeader(value = TOKEN_HEADER, required = false) token: String?,
    ) {
        TokenGuard.require(token, configuredToken())
        contexts.delete(parseUserId(userId))
    }

    @PutMapping("/internal/users/{userId}/interest-feedback")
    fun feedback(
        @PathVariable userId: String,
        @RequestHeader(value = TOKEN_HEADER, required = false) token: String?,
        @RequestBody body: InterestFeedbackInput,
    ) {
        TokenGuard.require(token, configuredToken())
        contexts.recordFeedback(parseUserId(userId), body)
    }

    @PutMapping("/internal/users/{userId}/interest-context")
    fun replace(
        @PathVariable userId: String,
        @RequestHeader(value = TOKEN_HEADER, required = false) token: String?,
        @RequestBody body: InterestContextInput,
    ): InterestContext {
        TokenGuard.require(token, configuredToken())
        val parsed = parseUserId(userId)
        if (body.userId.isNotBlank() && parseUserId(body.userId) != parsed) {
            throw ApiException(HttpStatus.BAD_REQUEST, "userId must match path")
        }
        return contexts.replace(parsed, body)
    }

    private fun parseUserId(raw: String): UUID = try {
        UUID.fromString(raw)
    } catch (_: IllegalArgumentException) {
        throw ApiException(HttpStatus.BAD_REQUEST, "invalid user id")
    }
}
