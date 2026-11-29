package timesupapi.interests

import org.springframework.http.HttpStatus
import org.springframework.http.MediaType
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RestController
import timesupapi.platform.ApiException
import timesupapi.platform.IdentityUser

data class InterestReportImportResponse(val imported: Int)

/** Portable report reads and explicit report imports. */
@RestController
class InterestReportController(
    private val user: IdentityUser,
    private val reports: InterestReportService,
    private val flags: InterestFlagsService,
) {
    @GetMapping("/interests/report", headers = ["X-Api-Version=1"])
    fun report(): InterestImportReport = reports.report(user.id)

    @GetMapping("/interests/report.txt", headers = ["X-Api-Version=1"], produces = [MediaType.TEXT_PLAIN_VALUE])
    fun reportText(): String = reports.text(reports.report(user.id))

    @PostMapping("/interests/import/report", headers = ["X-Api-Version=1"])
    fun importReport(@RequestBody report: InterestImportReport): InterestReportImportResponse {
        requireImportEnabled()
        return InterestReportImportResponse(reports.import(user.id, report))
    }

    private fun requireImportEnabled() {
        if (!flags.flags().importEnabled) throw ApiException(HttpStatus.NOT_FOUND, "interest import is disabled")
    }
}
