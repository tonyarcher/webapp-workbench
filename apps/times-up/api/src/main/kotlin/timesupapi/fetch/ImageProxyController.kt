package timesupapi.fetch

import org.springframework.http.MediaType
import org.springframework.http.ResponseEntity
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RestController
data class ImageProxyRequest(val url: String?)

/**
 * Same-origin image bytes for the offline pack. Requires auth like every
 * other data route; SSRF safety comes from the pinned DNS fetcher, a 5 MB
 * cap, and an image-only content-type gate.
 */
@RestController
class ImageProxyController(private val images: ImageProxyService) {
    @PostMapping("/images/fetch", headers = ["X-Api-Version=1"])
    fun fetch(@RequestBody body: ImageProxyRequest): ResponseEntity<ByteArray> {
        val raw = body.url?.trim().orEmpty()
        val image = images.fetch(raw)
        return ResponseEntity.ok()
            .contentType(MediaType.parseMediaType(image.contentType))
            .contentLength(image.bytes.size.toLong())
            .body(image.bytes)
    }
}
