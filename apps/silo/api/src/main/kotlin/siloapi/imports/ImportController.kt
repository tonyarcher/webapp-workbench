package siloapi.imports

import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestHeader
import org.springframework.web.bind.annotation.RestController

private const val TOKEN_HEADER = "X-Silo-Token"

@RestController
class ImportController(private val service: ImportService) {
    @PostMapping("/internal/import")
    fun apply(
        @RequestHeader(value = TOKEN_HEADER, required = false) token: String?,
        @RequestBody body: ImportBody,
    ): ImportResult {
        TokenGuard.require(token, System.getenv("SILO_TOKEN").orEmpty())
        return service.apply(body)
    }
}
