package timesupapi.interests

import org.springframework.http.HttpStatus
import org.springframework.http.ResponseEntity
import org.springframework.web.bind.annotation.ExceptionHandler
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PutMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RestController
import timesupapi.platform.IdentityUser
import timesupapi.silo.SiloInterestPublisher
import timesupapi.silo.publishInterestQuietly

@RestController
class MuteRuleController(
    private val user: IdentityUser,
    private val service: MuteService,
    private val lane: PromotionLaneService,
    private val siloPublisher: SiloInterestPublisher? = null,
) {
    @GetMapping("/interests/mutes", headers = ["X-Api-Version=1"])
    fun list(): MuteRulesResponse = service.snapshot(user.id)

    @PutMapping("/interests/mutes", headers = ["X-Api-Version=1"])
    fun sync(@RequestBody body: MuteSyncRequest): MuteRulesResponse {
        val result = service.sync(user.id, body.expectedVersion, body.rules)
        lane.invalidate(user.id)
        siloPublisher?.let { publishInterestQuietly(it, user.id) }
        return result
    }

    @ExceptionHandler(MuteSyncConflictException::class)
    fun conflict(ex: MuteSyncConflictException): ResponseEntity<MuteConflictResponse> =
        ResponseEntity.status(HttpStatus.CONFLICT).body(ex.response)
}
