package userapi.web

import jakarta.servlet.http.HttpServletRequest
import jakarta.validation.Valid
import org.springframework.http.HttpStatus
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RestController
import userapi.accounts.AccountServices
import userapi.accounts.StoredProfileMeta
import userapi.domain.validAppsFilter
import userapi.domain.validAppsPinned

/**
 * Gateway umbrella preferences on the profile: the apps launcher filter
 * text and pinned apps. Reads ride on GET /me; writes are a POST so the
 * CSRF filter pair applies unchanged.
 */
@RestController
class ProfileMetaController(private val accounts: AccountServices) {
    @PostMapping("/me/meta", headers = ["X-Api-Version=1"])
    fun updateMeta(@RequestBody @Valid body: MetaUpdateBody, request: HttpServletRequest): MetaBody {
        val metaStore = accounts.profileMeta
            ?: throw ApiException(HttpStatus.SERVICE_UNAVAILABLE, "unavailable", "database offline")
        val session = requestSession(request)
        val current = metaStore.read(session.userId)
        val merged = StoredProfileMeta(
            appsFilter = body.appsFilter?.let { validAppsFilter(it) ?: badMeta() } ?: current.appsFilter,
            appsPinned = body.appsPinned?.let { validAppsPinned(it) ?: badMeta() } ?: current.appsPinned,
        )
        metaStore.write(session.userId, merged)
        return merged.toBody()
    }

    private fun badMeta(): Nothing = throw ApiException(
        HttpStatus.BAD_REQUEST,
        "validation",
        "apps filter or pinned apps are not valid",
    )
}

internal fun StoredProfileMeta.toBody(): MetaBody = MetaBody(appsFilter = appsFilter, appsPinned = appsPinned)

internal fun profileMetaBody(accounts: AccountServices, userId: java.util.UUID): MetaBody =
    (accounts.profileMeta?.read(userId) ?: StoredProfileMeta()).toBody()
