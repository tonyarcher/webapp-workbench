package workbench

import kotlin.test.AfterTest
import kotlin.test.BeforeTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class SchemaDocsRenderTest {
    private fun sampleSchema(): Map<String, Any?> = mapOf(
        "name" to "users",
        "desc" to "Identity <script>alert(1)</script>",
        "tables" to listOf(
            mapOf<String, Any?>(
                "name" to "accounts",
                "schema" to "public",
                "type" to "BASE TABLE",
                "comment" to "one row per account",
                "columns" to listOf(
                    mapOf<String, Any?>(
                        "name" to "id",
                        "type" to "bigint",
                        "nullable" to false,
                        "default" to null,
                        "comment" to "",
                    ),
                    mapOf<String, Any?>(
                        "name" to "email",
                        "type" to "text",
                        "nullable" to true,
                        "default" to null,
                        "comment" to "login",
                    ),
                ),
                "constraints" to listOf(
                    mapOf<String, Any?>(
                        "name" to "accounts_pkey",
                        "type" to "PRIMARY KEY",
                        "def" to "PRIMARY KEY (id)",
                        "table" to "accounts",
                        "columns" to listOf("id"),
                    ),
                    mapOf<String, Any?>(
                        "name" to "accounts_email_key",
                        "type" to "UNIQUE",
                        "def" to "UNIQUE (email)",
                        "table" to "accounts",
                        "columns" to listOf("email"),
                    ),
                ),
                "indexes" to listOf(
                    mapOf<String, Any?>(
                        "name" to "accounts_email_idx",
                        "def" to "CREATE INDEX ... (email)",
                        "table" to "accounts",
                        "columns" to listOf("email"),
                    ),
                ),
            ),
        ),
        "relations" to listOf(
            mapOf<String, Any?>(
                "table" to "sessions",
                "columns" to listOf("account_id"),
                "parent_table" to "accounts",
                "parent_columns" to listOf("id"),
                "cardinality" to "zero_or_more",
                "parent_cardinality" to "exactly_one",
            ),
        ),
    )

    @Test
    fun indexLinksEachDatabaseWithCounts() {
        val pages = schemaRenderSite(mapOf("users" to sampleSchema()), "2026-12-11T00:00:00Z")
        val index = pages.getValue("index.html")
        assertTrue("href=\"users.html\"" in index)
        assertTrue("users" in index)
        assertTrue("2026-12-11T00:00:00Z" in index)
    }

    @Test
    fun databasePageListsTablesColumnsConstraintsIndexes() {
        val pages = schemaRenderSite(mapOf("users" to sampleSchema()), "2026-12-11T00:00:00Z")
        val page = pages.getValue("users.html")
        assertTrue("public.accounts" in page)
        assertTrue("bigint" in page)
        assertTrue("accounts_pkey" in page)
        assertTrue("accounts_email_idx" in page)
        assertTrue("sessions" in page)
    }

    @Test
    fun databasePageEscapesHtmlInComments() {
        val pages = schemaRenderSite(mapOf("users" to sampleSchema()), "2026-12-11T00:00:00Z")
        val page = pages.getValue("users.html")
        assertFalse("<script>alert(1)</script>" in page)
        assertTrue("&lt;script&gt;" in page)
    }

    @Test
    fun primaryKeyColumnIsMarked() {
        val pages = schemaRenderSite(mapOf("users" to sampleSchema()), "2026-12-11T00:00:00Z")
        assertTrue("PK" in pages.getValue("users.html"))
    }

    @Test
    fun tablePageHasRelationsPicture() {
        val accounts = (sampleSchema()["tables"] as List<*>).first() as Map<*, *>
        val sessions = mapOf<String, Any?>(
            "name" to "sessions",
            "schema" to "public",
            "type" to "BASE TABLE",
            "comment" to "",
            "columns" to listOf(
                mapOf<String, Any?>(
                    "name" to "id",
                    "type" to "bigint",
                    "nullable" to false,
                    "default" to null,
                    "comment" to "",
                ),
                mapOf<String, Any?>(
                    "name" to "account_id",
                    "type" to "bigint",
                    "nullable" to false,
                    "default" to null,
                    "comment" to "",
                ),
            ),
            "constraints" to listOf(
                mapOf<String, Any?>(
                    "name" to "sessions_account_fk",
                    "type" to "FOREIGN KEY",
                    "def" to "FK",
                    "table" to "sessions",
                    "columns" to listOf("account_id"),
                ),
            ),
            "indexes" to emptyList<Any?>(),
        )
        val schema = mapOf<String, Any?>(
            "name" to "users",
            "tables" to listOf(accounts, sessions),
            "relations" to listOf(
                mapOf<String, Any?>(
                    "table" to "public.sessions",
                    "columns" to listOf("account_id"),
                    "parent_table" to "public.accounts",
                    "parent_columns" to listOf("id"),
                ),
            ),
        )
        val pages = schemaRenderSite(mapOf("users" to schema), "2026-12-11T00:00:00Z")
        val tablePage = pages.getValue("users--public.accounts.html")
        assertTrue("Relations picture" in tablePage)
        assertTrue("<svg" in tablePage)
        assertTrue("href=\"users--public.sessions.html\"" in tablePage)
        assertTrue("account_id" in tablePage)
        assertTrue("href=\"users--public.accounts.html\"" in pages.getValue("users.html"))
    }

    @Test
    fun graphPageEmbedsDataAndScript() {
        val pages = schemaRenderSite(mapOf("users" to sampleSchema()), "2026-12-11T00:00:00Z")
        val graph = pages.getValue("users--graph.html")
        assertTrue("<script src=\"explorer/schema-explorer.js\"></script>" in graph)
        assertTrue("id=\"root\"" in graph)
        assertTrue("id=\"graph-data\"" in graph)
        assertTrue("public.accounts" in graph)
        assertTrue("href=\"users--graph.html\"" in pages.getValue("users.html"))
        assertTrue("users--graph.html#public.accounts" in pages.getValue("users--public.accounts.html"))
    }

    @Test
    fun emptySchemaDoesNotCrash() {
        val pages = schemaRenderSite(
            mapOf("empty" to mapOf("name" to "empty", "tables" to emptyList<Any?>())),
            "2026-12-11T00:00:00Z",
        )
        assertTrue("empty" in pages.getValue("empty.html"))
        assertTrue("empty" in pages.getValue("index.html"))
    }
}

class SchemaDocsRunTest {
    private var savedTbls: ((SchemaDocsConfig, List<String>) -> TblsResult?)? = null
    private var savedS3: ((SchemaDocsConfig, String, String, ByteArray, String, String) -> ByteArray)? = null

    @BeforeTest
    fun saveSeams() {
        savedTbls = tblsRunner
        savedS3 = s3Requester
    }

    @AfterTest
    fun restoreSeams() {
        savedTbls?.let { tblsRunner = it }
        savedS3?.let { s3Requester = it }
    }

    private fun makeConfig(): SchemaDocsConfig = SchemaDocsConfig(
        databases = listOf("users"),
        pgHost = "postgres",
        pgPort = "5432",
        pgUser = "rss",
        pgPassword = "s3cr3t!pw",
        s3Bucket = "bucket",
        s3Prefix = "apps/schema-docs",
        s3Region = "us-east-1",
        s3Endpoint = "http://seaweedfs:8333",
        s3AccessKey = "workbench",
        s3SecretKey = "workbench-secret",
    )

    @Test
    fun canonicalQuerySortsPairsByNameThenValue() {
        assertEquals(
            "list-type=2&prefix=apps%2Fschema-docs%2F",
            canonicalQueryString("prefix=apps%2Fschema-docs%2F&list-type=2"),
        )
    }

    @Test
    fun canonicalQueryContinuationTokenSortsFirst() {
        assertEquals(
            "continuation-token=t&list-type=2&prefix=p",
            canonicalQueryString("list-type=2&prefix=p&continuation-token=t"),
        )
    }

    @Test
    fun staleKeysDeletesOnlyInsidePrefix() {
        val existing = listOf(
            "apps/schema-docs/index.html",
            "apps/schema-docs/old.html",
            "apps/schema-docs-old/keep.html",
            "apps/other-app/page.html",
        )
        assertEquals(
            listOf("apps/schema-docs/old.html"),
            schemaStaleKeys(existing, mapOf("index.html" to ByteArray(0)), emptyList(), "apps/schema-docs/"),
        )
    }

    @Test
    fun staleKeysPreservesFailedDatabasePages() {
        val existing = listOf(
            "apps/schema-docs/index.html",
            "apps/schema-docs/users.html",
            "apps/schema-docs/users.json",
            "apps/schema-docs/users.svg",
            "apps/schema-docs/users--public.accounts.html",
        )
        assertEquals(
            emptyList(),
            schemaStaleKeys(existing, mapOf("index.html" to ByteArray(0)), listOf("users"), "apps/schema-docs/"),
        )
    }

    @Test
    fun dsnCarriesNoPassword() {
        val dsn = schemaDsn(makeConfig(), "users")
        assertFalse("s3cr3t" in dsn)
        assertTrue("postgres://rss@postgres:5432/users" in dsn)
    }

    @Test
    fun redactBlanksRawAndQuotedSecret() {
        assertEquals(
            "dial *** and *** failed",
            schemaRedact("dial s3cr3t!pw and s3cr3t%21pw failed", "s3cr3t!pw"),
        )
    }

    @Test
    fun contentTypesBySuffix() {
        assertEquals("image/svg+xml", schemaContentTypeFor("users.svg"))
        assertEquals("application/json", schemaContentTypeFor("users.json"))
        assertEquals("application/javascript", schemaContentTypeFor("graph.js"))
        assertEquals("text/html; charset=utf-8", schemaContentTypeFor("users.html"))
    }

    @Test
    fun missingBucketFails() {
        assertFailsWith<IllegalStateException> {
            loadSchemaDocsConfig(mapOf("S3_BUCKET" to ""))
        }
    }

    @Test
    fun prefixComposition() {
        val config = loadSchemaDocsConfig(mapOf("S3_BUCKET" to "bucket", "S3_PREFIX" to "/apps/"))
        assertEquals("apps/schema-docs", config.s3Prefix)
    }

    @Test
    fun prefixAbsent() {
        val config = loadSchemaDocsConfig(mapOf("S3_BUCKET" to "bucket", "S3_PREFIX" to ""))
        assertEquals("schema-docs", config.s3Prefix)
    }

    @Test
    fun tblsTimeoutReturnsNull() {
        tblsRunner = { _, _ -> null }
        assertNull(runTbls(makeConfig(), listOf("out", "-t", "json", "dsn")))
    }

    @Test
    fun listKeysFollowsContinuationTokens() {
        val queries = mutableListOf<String>()
        val ns = "xmlns=\"http://s3.amazonaws.com/doc/2006-03-01/\""
        val page1 = (
            "<ListBucketResult $ns><IsTruncated>true</IsTruncated>" +
                "<NextContinuationToken>tok123</NextContinuationToken>" +
                "<Contents><Key>apps/schema-docs/a.html</Key></Contents></ListBucketResult>"
            ).toByteArray()
        val page2 = (
            "<ListBucketResult $ns><IsTruncated>false</IsTruncated>" +
                "<Contents><Key>apps/schema-docs/b.html</Key></Contents></ListBucketResult>"
            ).toByteArray()
        s3Requester = { _, _, _, _, query, _ ->
            queries.add(query)
            if ("continuation-token" in query) page2 else page1
        }
        val keys = schemaListKeys(makeConfig())
        assertEquals(listOf("apps/schema-docs/a.html", "apps/schema-docs/b.html"), keys)
        assertTrue("prefix=apps%2Fschema-docs%2F" in queries[0])
        assertTrue("continuation-token=tok123" in queries[1])
    }
}
