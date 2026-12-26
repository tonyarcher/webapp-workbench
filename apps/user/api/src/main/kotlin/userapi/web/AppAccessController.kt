package userapi.web

import jakarta.servlet.http.HttpServletRequest
import jakarta.validation.Valid
import jakarta.validation.constraints.Size
import org.springframework.http.HttpStatus
import org.springframework.http.ResponseEntity
import org.springframework.web.bind.annotation.DeleteMapping
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestParam
import org.springframework.web.bind.annotation.RestController
import userapi.accounts.AccountServices
import userapi.accounts.AppAccessStore
import userapi.accounts.StoredAppAccess
import userapi.domain.ADMIN_APP
import userapi.domain.ADMIN_ROLE
import userapi.domain.validAppName
import userapi.domain.validRoleName
import userapi.domain.validUsername
import java.util.UUID

/**
 * Per-app access grants. /me/access answers one question for a caller holding
 * the session cookie (the gateway's auth_request for login-protected apps):
 * may this user use this app, and at which role? /admin/app-access lists,
 * grants, and revokes rows; it requires the admin role on the accounts app
 * itself, so grant management is bootstrapped by one SQL insert (see
 * V20__app_access.sql) and then administered from the accounts screen.
 */
@RestController
class AppAccessController(private val accounts: AccountServices) {
    @GetMapping("/me/access", headers = ["X-Api-Version=1"])
    fun myAccess(@RequestParam app: String, request: HttpServletRequest): AccessBody {
        val session = requestSession(request)
        val valid = validAppName(app) ?: throw badRequest("invalid app")
        val grant = accessStore().findByUserAndApp(session.userId, valid)
            ?: throw ApiException(HttpStatus.FORBIDDEN, "forbidden", "no access grant for this app")
        return AccessBody(valid, grant.role)
    }

    @GetMapping("/admin/app-access", headers = ["X-Api-Version=1"])
    fun listGrants(request: HttpServletRequest): List<GrantBody> {
        requireAdmin(request)
        return accessStore().listAll().map { it.toBody() }
    }

    @PostMapping("/admin/app-access", headers = ["X-Api-Version=1"])
    fun grantAccess(@RequestBody @Valid body: GrantRequest, request: HttpServletRequest): GrantBody {
        requireAdmin(request)
        val parsed = validated(body)
        val stored = accessStore().grant(parsed.first, parsed.second, parsed.third)
            ?: throw ApiException(HttpStatus.NOT_FOUND, "not_found", "no such user")
        return stored.toBody()
    }

    private fun validated(body: GrantRequest): Triple<String, String, String> {
        val username = orBadRequest(validUsername(body.username), "invalid username")
        val app = orBadRequest(validAppName(body.app), "invalid app")
        val role = orBadRequest(validRoleName(body.role), "invalid role")
        return Triple(username, app, role)
    }

    private fun <T> orBadRequest(value: T?, message: String): T = value ?: throw badRequest(message)

    @DeleteMapping("/admin/app-access/{id}", headers = ["X-Api-Version=1"])
    fun revokeAccess(@PathVariable id: UUID, request: HttpServletRequest): ResponseEntity<Unit> {
        requireAdmin(request)
        if (!accessStore().revoke(id)) {
            throw ApiException(HttpStatus.NOT_FOUND, "not_found", "no such grant")
        }
        return ResponseEntity.noContent().build()
    }

    private fun accessStore(): AppAccessStore =
        accounts.appAccess ?: throw ApiException(HttpStatus.SERVICE_UNAVAILABLE, "unavailable", "app access offline")

    private fun requireAdmin(request: HttpServletRequest) {
        val session = requestSession(request)
        val grant = accessStore().findByUserAndApp(session.userId, ADMIN_APP)
        if (grant?.role != ADMIN_ROLE) {
            throw ApiException(HttpStatus.FORBIDDEN, "forbidden", "admin role required")
        }
    }

    private fun badRequest(message: String): ApiException = ApiException(HttpStatus.BAD_REQUEST, "validation", message)

    private fun StoredAppAccess.toBody(): GrantBody = GrantBody(id.toString(), username, app, role)
}

data class AccessBody(val app: String, val role: String)

data class GrantBody(val id: String, val username: String, val app: String, val role: String)

data class GrantRequest(
    @field:Size(max = 256) val username: String,
    @field:Size(max = 256) val app: String,
    @field:Size(max = 256) val role: String,
)
