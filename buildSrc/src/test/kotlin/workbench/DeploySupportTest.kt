package workbench

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class DeploySupportTest {
    @Test
    fun schemaDocsAutoRunNeedsBucketAndApiService() {
        val bucket = mapOf("S3_BUCKET" to "b")
        val apis = setOf("user-api")
        assertEquals(false, schemaDocsAutoRun(listOf("user-api"), apis, emptyMap()))
        assertEquals(false, schemaDocsAutoRun(listOf("user-api"), apis, bucket + ("SCHEMA_DOCS_AUTO" to "0")))
        assertEquals(true, schemaDocsAutoRun(listOf("user-api"), apis, bucket))
        assertEquals(true, schemaDocsAutoRun(emptyList(), apis, bucket))
        assertEquals(false, schemaDocsAutoRun(listOf("football"), apis, bucket))
    }

    @Test
    fun schemaDocsAuthSubrequestSanitizesForwardedHeaders() {
        val token = schemaDocsToken(mapOf("S3_BUCKET" to "b", "SCHEMA_DOCS_REQUIRE_LOGIN" to "1"))
        assertTrue("proxy_set_header X-Forwarded-For \$remote_addr;" in token, token)
        assertTrue("proxy_set_header Forwarded \"\";" in token, token)
    }

    @Test
    fun schemaDocsEndpointRewritesLoopbackToTheComposeNetwork() {
        assertEquals(
            "http://seaweedfs:8333",
            schemaDocsEndpoint(mapOf("S3_ENDPOINT" to "http://127.0.0.1:9000")),
        )
        assertEquals(
            "https://s3.example.com",
            schemaDocsEndpoint(mapOf("S3_ENDPOINT" to "https://s3.example.com")),
        )
        assertEquals("", schemaDocsEndpoint(emptyMap()))
    }

    @Test
    fun dotenvLineStripsABomSoTheFirstKeySurvives() {
        // PowerShell's Set-Content writes a UTF-8 BOM. Without stripping it the
        // first key parses as "\uFEFFPUBLIC_ORIGIN" and vanishes, which left
        // `${PUBLIC_ORIGIN}` unexpanded in the rendered gateway config.
        assertEquals(
            "PUBLIC_ORIGIN" to "https://host.example",
            dotenvLine("\uFEFFPUBLIC_ORIGIN=https://host.example"),
        )
    }

    @Test
    fun certHostsOfAddsTheAssetHostWhenTlsIsOn() {
        val env = mapOf("ASSETS_HOST" to "assets.example")
        assertEquals(listOf("a.example", "assets.example"), certHostsOf(env, listOf("a.example")))
    }

    @Test
    fun certHostsOfKeepsTlsOffWhenNoHostsAreSet() {
        // No TLS hosts means no certs, so the asset host must not turn TLS on.
        assertEquals(emptyList(), certHostsOf(mapOf("ASSETS_HOST" to "assets.example"), emptyList()))
    }

    @Test
    fun certHostsOfDedupesAnAssetHostAlreadyInTlsHosts() {
        assertEquals(listOf("a.example"), certHostsOf(mapOf("ASSETS_HOST" to "a.example"), listOf("a.example")))
    }

    @Test
    fun certHostsOfIgnoresABlankAssetHost() {
        assertEquals(listOf("a.example"), certHostsOf(mapOf("ASSETS_HOST" to "   "), listOf("a.example")))
    }
}
