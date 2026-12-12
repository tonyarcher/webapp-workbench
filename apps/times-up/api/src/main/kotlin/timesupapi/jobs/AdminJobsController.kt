package timesupapi.jobs

import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RestController
import timesupapi.platform.IdentityUser
import timesupapi.platform.requireAdmin

data class AdminJobsJson(val jobs: List<JobStatusJson>)

data class JobActionJson(val jobId: String, val paused: Boolean? = null, val ranCount: Int? = null)

/** Q4 admin jobs: status list plus audited pause/resume/run-now actions. */
@RestController
class AdminJobsController(private val user: IdentityUser, private val service: AdminJobsService) {
    @GetMapping("/admin/jobs", headers = ["X-Api-Version=1"])
    fun list(): AdminJobsJson {
        requireAdmin(user.isAdmin)
        return AdminJobsJson(service.list())
    }

    @PostMapping("/admin/jobs/{jobId}/pause", headers = ["X-Api-Version=1"])
    fun pause(@PathVariable jobId: String): JobActionJson {
        requireAdmin(user.isAdmin)
        service.setPaused(user.id, jobId, true)
        return JobActionJson(jobId, paused = true)
    }

    @PostMapping("/admin/jobs/{jobId}/resume", headers = ["X-Api-Version=1"])
    fun resume(@PathVariable jobId: String): JobActionJson {
        requireAdmin(user.isAdmin)
        service.setPaused(user.id, jobId, false)
        return JobActionJson(jobId, paused = false)
    }

    @PostMapping("/admin/jobs/{jobId}/run-now", headers = ["X-Api-Version=1"])
    fun runNow(@PathVariable jobId: String): JobActionJson {
        requireAdmin(user.isAdmin)
        return JobActionJson(jobId, ranCount = service.runNow(user.id, jobId))
    }
}
