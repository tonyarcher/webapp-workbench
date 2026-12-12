package timesupapi.usage

import org.springframework.http.HttpStatus
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RestController
import timesupapi.platform.ApiException
import timesupapi.platform.IdentityUser
import java.time.LocalDate
import java.time.ZoneOffset

@RestController
class TrendsController(
    private val user: IdentityUser,
    private val service: TrendsService,
    private val usageEnabled: UsageEnabled,
) {
    @GetMapping("/usage/trends", headers = ["X-Api-Version=1"])
    fun trends(): TrendsJson {
        if (!usageEnabled.value) throw ApiException(HttpStatus.NOT_FOUND, "Not found")
        return service.trends(LocalDate.now(ZoneOffset.UTC))
    }
}
