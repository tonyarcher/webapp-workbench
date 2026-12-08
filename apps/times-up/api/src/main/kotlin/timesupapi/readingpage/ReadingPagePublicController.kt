package timesupapi.readingpage

import org.springframework.http.MediaType
import org.springframework.http.ResponseEntity
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.RequestParam
import org.springframework.web.bind.annotation.RestController

@RestController
class ReadingPagePublicController(private val service: ReadingPageService) {
    @GetMapping("/reading/{slug}", produces = [MediaType.TEXT_HTML_VALUE])
    fun serve(@PathVariable slug: String, @RequestParam(required = false) t: String?): ResponseEntity<String> =
        ResponseEntity.ok()
            .contentType(MediaType.TEXT_HTML)
            .body(service.serve(slug, t))
}
