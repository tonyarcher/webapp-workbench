package timesupapi.bundles

import org.springframework.http.HttpStatus
import org.springframework.http.MediaType
import org.springframework.http.ResponseEntity
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RestController
import timesupapi.feeds.OpmlImportResult
import timesupapi.feeds.OpmlImportService
import timesupapi.feeds.escXml
import timesupapi.platform.ApiException
import timesupapi.platform.IdentityUser

data class BundleCatalogJson(val bundles: List<BundleJson>)

@RestController
class BundleController(private val user: IdentityUser, private val importer: OpmlImportService) {
    @GetMapping("/bundles", headers = ["X-Api-Version=1"])
    fun list(): BundleCatalogJson = BundleCatalogJson(BundleCatalog.all.map { BundleCatalog.toJson(it) })

    @GetMapping("/bundles/{id}", headers = ["X-Api-Version=1"])
    fun detail(@PathVariable id: String): BundleJson = BundleCatalog.byId(id)?.let { BundleCatalog.toJson(it) }
        ?: throw ApiException(HttpStatus.NOT_FOUND, "bundle not found")

    @GetMapping("/bundles/{id}/opml", produces = [MediaType.TEXT_XML_VALUE], headers = ["X-Api-Version=1"])
    fun opml(@PathVariable id: String): ResponseEntity<String> {
        val def = BundleCatalog.byId(id) ?: throw ApiException(HttpStatus.NOT_FOUND, "bundle not found")
        val xml = buildBundleOpml(def)
        return ResponseEntity.ok().contentType(MediaType.parseMediaType("text/xml; charset=utf-8")).body(xml)
    }

    @PostMapping("/bundles/{id}/import", headers = ["X-Api-Version=1"])
    fun importBundle(@PathVariable id: String): OpmlImportResult {
        val def = BundleCatalog.byId(id) ?: throw ApiException(HttpStatus.NOT_FOUND, "bundle not found")
        return importer.run(user.id, buildBundleOpml(def))
    }
}

internal fun buildBundleOpml(def: BundleDef): String {
    val lines = mutableListOf(
        """<?xml version="1.0" encoding="UTF-8"?>""",
        """<opml version="2.0">""",
        "<head><title>" + escXml(def.title) + "</title></head>",
        "<body>",
    )
    for (f in def.feeds) {
        val text = escXml(f.title)
        val html = escXml(f.htmlUrl.orEmpty())
        lines.add(
            "  <outline type=\"rss\" text=\"" + text + "\" title=\"" + text + "\" xmlUrl=\"" + escXml(f.xmlUrl) +
                "\" htmlUrl=\"" +
                html +
                "\"/>",
        )
    }
    lines.add("</body>")
    lines.add("</opml>")
    return lines.joinToString("\n")
}
