package workbench

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class SchemaDocsTest {
    @Test
    fun schemaDocsTokenMapsSchemasOntoTheStorePrefix() {
        val env = mapOf("S3_BUCKET" to "workbench-assets", "S3_PREFIX" to "apps")
        val block = schemaDocsToken(env)
        assertTrue(block.contains("location = /schemas {"), block)
        assertTrue(block.contains("return 301 /schemas/\$is_args\$args;"), block)
        assertTrue(block.contains("location = /schemas/ {"), block)
        assertTrue(block.contains("rewrite ^/schemas/.*\$ /workbench-assets/apps/schema-docs/index.html break;"), block)
        assertTrue(block.contains("location /schemas/ {"), block)
        assertTrue(block.contains("rewrite ^/schemas/(.*)\$ /workbench-assets/apps/schema-docs/\$1 break;"), block)
        assertTrue(block.contains("set \$upstream_store http://seaweedfs:8333;"), block)
        assertTrue(block.contains("proxy_pass \$upstream_store;"), block)
    }

    @Test
    fun schemaDocsTokenIsEmptyWithoutABucket() {
        assertEquals("", schemaDocsToken(emptyMap()))
        assertEquals("", schemaDocsToken(mapOf("S3_BUCKET" to "  ")))
    }

    @Test
    fun schemaDocsTokenIsPublicByDefault() {
        val block = schemaDocsToken(mapOf("S3_BUCKET" to "bucket"))
        assertFalse(block.contains("auth_request"), block)
        assertFalse(block.contains("__schema_docs_auth"), block)
    }

    @Test
    fun schemaDocsTokenRequiresLoginWhenFlagged() {
        val env = mapOf("S3_BUCKET" to "bucket", "SCHEMA_DOCS_REQUIRE_LOGIN" to "1")
        val block = schemaDocsToken(env)
        assertTrue(block.contains("auth_request /__schema_docs_auth;"), block)
        assertTrue(block.contains("error_page 401 = @schema_docs_login;"), block)
        assertTrue(block.contains("location = /__schema_docs_auth {"), block)
        assertTrue(block.contains("internal;"), block)
        assertTrue(block.contains("set \$upstream_schema_auth http://user-api:3000;"), block)
        assertTrue(block.contains("proxy_pass \$upstream_schema_auth/me/access?app=schema-docs;"), block)
        assertTrue(block.contains("proxy_set_header Cookie \$http_cookie;"), block)
        assertTrue(block.contains("proxy_set_header X-Api-Version 1;"), block)
        assertTrue(block.contains("return 302 /auth/?return=\$request_uri;"), block)
    }

    @Test
    fun schemaDocsTokenAllowsTheGraphScriptOnly() {
        val block = schemaDocsToken(mapOf("S3_BUCKET" to "bucket"))
        assertTrue(block.contains("script-src 'self';"), block)
        assertFalse(block.contains("script-src 'unsafe-inline'"), block)
    }

    @Test
    fun schemaDocsTokenOmitsPrefixWhenUnset() {
        val block = schemaDocsToken(mapOf("S3_BUCKET" to "bucket"))
        assertTrue(block.contains("/bucket/schema-docs/index.html"), block)
    }
}
