package workbench

/**
 * The login gate for /schemas/, emitted only when SCHEMA_DOCS_REQUIRE_LOGIN=1.
 * auth_request asks user-api whether the session cookie carries a schema-docs
 * grant (GET /me/access); nginx forwards the browser's Cookie header on the
 * subrequest, and user-api needs the version header its routes require. A 401
 * (not signed in) redirects to the accounts app, which returns the browser to
 * the original path after login via its return-path handling; a 403 (signed
 * in, no grant) stays a plain 403.
 */
private fun schemaDocsAuthLocations(): List<String> = listOf(
    "    # Login gate: user-api checks the session cookie for a schema-docs grant.",
    "    location = /__schema_docs_auth {",
    "        internal;",
    "        set \$upstream_schema_auth http://user-api:3000;",
    "        proxy_pass \$upstream_schema_auth/me/access?app=schema-docs;",
    "        proxy_set_header Cookie \$http_cookie;",
    "        proxy_set_header X-Api-Version 1;",
    "        proxy_pass_request_body off;",
    "        proxy_set_header Content-Length \"\";",
    "        proxy_set_header Host \$host;",
    "        proxy_set_header X-Forwarded-For \$remote_addr;",
    "        proxy_set_header Forwarded \"\";",
    "    }",
    "",
    "    location @schema_docs_login {",
    "        return 302 /auth/?return=\$request_uri;",
    "    }",
)

/**
 * The schema-docs locations for the gateway's own host, or "" when the store is
 * unset. The schema-docs runner (compose profile "tools") publishes one static
 * page per database under <S3_PREFIX>/schema-docs/; this maps /schemas/ onto
 * that prefix. The pages are script-free, so the policy pins style to the
 * inline stylesheet and images to the store. Main host only: schema names are
 * operator material, so they stay off the asset origin. SCHEMA_DOCS_REQUIRE_LOGIN=1
 * puts the locations behind user-api's per-app access grants (see
 * schemaDocsAuthLocations); unset keeps them public like the static apps.
 */
internal fun schemaDocsToken(env: Map<String, String>): String {
    val bucket = env["S3_BUCKET"]?.trim().orEmpty()
    if (bucket.isEmpty()) return ""
    val prefix = env["S3_PREFIX"]?.trim().orEmpty()
    val storePath = s3StorePath(bucket, prefix, "/schema-docs/")
    val headers = listOf(
        "add_header Cache-Control \"no-cache\";",
        "add_header Content-Security-Policy \"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'self'\";",
        "add_header X-Content-Type-Options \"nosniff\" always;",
        "add_header X-Frame-Options \"SAMEORIGIN\" always;",
        "add_header Referrer-Policy \"strict-origin-when-cross-origin\" always;",
    )
    val requireLogin = env["SCHEMA_DOCS_REQUIRE_LOGIN"]?.trim() == "1"
    val authLines = if (requireLogin) {
        listOf(
            "auth_request /__schema_docs_auth;",
            "error_page 401 = @schema_docs_login;",
        )
    } else {
        emptyList()
    }
    val lines = mutableListOf(
        "",
        "    location = /schemas {",
        "        return 301 /schemas/\$is_args\$args;",
        "    }",
        "",
    )
    if (requireLogin) {
        lines.addAll(schemaDocsAuthLocations())
        lines.add("")
    }
    lines.addAll(
        proxyLocation(
            match = "= /schemas/",
            varName = "upstream_store",
            upstream = STORE_UPSTREAM,
            rewrite = "^/schemas/.*\$ /$storePath/index.html",
            headers = headers,
            extra = authLines,
        ),
    )
    lines.add("")
    lines.addAll(
        proxyLocation(
            match = "/schemas/",
            varName = "upstream_store",
            upstream = STORE_UPSTREAM,
            rewrite = "^/schemas/(.*)\$ /$storePath/\$1",
            headers = headers,
            extra = authLines,
        ),
    )
    return lines.joinToString("\n")
}
