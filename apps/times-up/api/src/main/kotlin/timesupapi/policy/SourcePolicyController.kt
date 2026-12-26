package timesupapi.policy

import jakarta.validation.constraints.Max
import jakarta.validation.constraints.Min
import org.springframework.validation.annotation.Validated
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PutMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestParam
import org.springframework.web.bind.annotation.RestController
import timesupapi.platform.IdentityUser

private const val DEFAULT_AUDIT_LIMIT = 50

/** Own source policy + audit trail. Authenticated and versioned like other data routes. */
@Validated
@RestController
class SourcePolicyController(
    private val user: IdentityUser,
    private val policies: SourcePolicyService,
    private val audit: AuditService,
) {
    @GetMapping("/source-policies", headers = ["X-Api-Version=1"])
    fun policy(): SourcePolicyJson = policies.policyFor(user.id)

    @PutMapping("/source-policies", headers = ["X-Api-Version=1"])
    fun update(@RequestBody body: SourcePolicyUpdateBody): SourcePolicyJson {
        val updated = policies.update(user.id, body.deniedHosts, body.allowedHosts, body.pausedKinds)
        val detail =
            "paused=" + updated.pausedKinds.size + " denied=" + updated.deniedHosts.size + " allowed=" +
                updated.allowedHosts.size
        audit.record(user.id, "policy.update", detail)
        return updated
    }

    @GetMapping("/audit", headers = ["X-Api-Version=1"])
    fun auditTrail(@RequestParam(required = false) @Min(1) @Max(100) limit: Int?): List<ConnectorAuditJson> =
        audit.list(user.id, limit ?: DEFAULT_AUDIT_LIMIT)
}
