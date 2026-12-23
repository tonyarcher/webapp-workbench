package workbench

import org.gradle.api.Project

/*
 * Gateway rendering: the @@TOKEN@@ values, the TLS host list, and the idempotent
 * render of deploy/nginx/default.conf from its template. Split out of
 * DeploySupport.kt to stay under the max-lines floor; it depends on the
 * asset-origin block builder in S3Support.kt, which is in the same package.
 */

fun splitHosts(raw: String): List<String> = raw.replace(",", " ").split(Regex("\\s+")).filter { it.isNotEmpty() }

/**
 * TLS hosts plus the asset origin's host. The leaf must cover the asset host or
 * the browser rejects the asset origin, so it joins the SANs automatically
 * rather than depending on `TLS_HOSTS` carrying it by hand. Empty when TLS is
 * off, so the asset host never turns TLS on by itself.
 */
fun certHostsOf(env: Map<String, String>, tlsHosts: List<String>): List<String> {
    if (tlsHosts.isEmpty()) return tlsHosts
    val assetsHost = env["ASSETS_HOST"]?.trim().orEmpty()
    return (tlsHosts + assetsHost).filter { it.isNotEmpty() }.distinct()
}

/**
 * TLS hardening shared by the gateway and the asset origin.
 *
 * TLS 1.3 negotiates its own suites; the cipher list pins TLS 1.2 to
 * ECDHE-only suites so every handshake has forward secrecy — a captured
 * stream stays useless without the ephemeral key, which is the harvest-now
 * property. There is deliberately no ssl_ecdh_curve line: OpenSSL 3.5+, which
 * the pinned nginx image carries, already leads its default group list with
 * the hybrid X25519MLKEM768 KEM, and naming a group the linked OpenSSL does
 * not know rejects the whole list with emerg at startup. An explicit list
 * would turn a future-proof default into a crash loop.
 */
fun tlsHardeningLines(): List<String> = listOf(
    "    ssl_protocols TLSv1.2 TLSv1.3;",
    "    ssl_prefer_server_ciphers on;",
    "    ssl_ciphers ECDHE-ECDSA-AES128-GCM-SHA256:ECDHE-ECDSA-AES256-GCM-SHA384:" +
        "ECDHE-ECDSA-CHACHA20-POLY1305:ECDHE-RSA-AES128-GCM-SHA256:" +
        "ECDHE-RSA-AES256-GCM-SHA384:ECDHE-RSA-CHACHA20-POLY1305;",
)

/** Values for the @@TOKEN@@ placeholders in the gateway template. */
fun Project.gatewayTokens(hosts: List<String>): Map<String, String> {
    val env = gatewayEnv()
    val tls = hosts.isNotEmpty()
    val redirect = tls && env["TLS_REDIRECT"] == "1"
    return mapOf(
        "HTTP_LISTEN" to if (redirect) "" else "    listen 80;",
        "TLS_LISTEN" to if (tls) "    listen 443 ssl;" else "",
        // The main server is the explicit 443 default so per-host vhosts
        // (mirrors) may sit anywhere in the file without swallowing
        // thinkpad.lan requests.
        "TLS_LISTEN_DEFAULT" to if (tls) "    listen 443 ssl default_server;" else "",
        "TLS_CERTS" to if (tls) {
            (
                listOf(
                    "    ssl_certificate /etc/nginx/certs/leaf.crt;",
                    "    ssl_certificate_key /etc/nginx/certs/leaf.key;",
                ) + tlsHardeningLines()
                ).joinToString("\n")
        } else {
            ""
        },
        "TLS_REDIRECT" to if (redirect) {
            "server {\n    listen 80;\n    server_name _;\n    return 301 https://\$host\$request_uri;\n}\n"
        } else {
            ""
        },
        "API_ROUTES" to apiRoutesToken(appCatalog.apiRoutes),
        "ASSET_SERVER" to assetServerBlock(s3Apps(env), env, tls, redirect),
        // The same per-app location set, on the gateway's own host. One nginx
        // serves every app from the store, so the per-app UI containers are
        // gone; this is the only path that serves them, which is why an unset
        // S3_BUCKET is a deploy error rather than a silent 404 (see deployValidate).
        "APP_LOCATIONS" to appLocationsToken(s3Apps(env), env),
        // Schema-docs pages live under one store prefix, not a dist/ publish, so
        // they get their own token rather than an entry in the per-app set.
        "SCHEMA_DOCS" to schemaDocsToken(env),
    )
}

/**
 * One prefix-stripping API proxy route: the public subpath, the nginx
 * variable name for its upstream, the compose address, and an optional
 * `proxy_read_timeout` for an API whose responses can outlast nginx's 60s
 * default. Derived from the catalog's `apiRoutes` (see [apiRoutesOf]); adding
 * an API is one catalog entry, not a copied location block.
 */
internal data class ApiRoute(
    val publicPath: String,
    val upstreamVar: String,
    val upstream: String,
    val readTimeout: String? = null,
)

/**
 * Derive the gateway routes from the catalog: the service key names the
 * compose address (`http://<service>:3000`) and, with dashes swapped for
 * underscores, the nginx variable — the shapes every hand-written block
 * already used. Only the public path and any timeout come from the catalog,
 * because neither is derivable from the service name.
 */
internal fun apiRoutesOf(specs: Map<String, ApiRouteSpec>): List<ApiRoute> = specs.map { (service, spec) ->
    ApiRoute(
        publicPath = spec.path,
        upstreamVar = "upstream_${service.replace('-', '_')}",
        upstream = "http://$service:3000",
        readTimeout = spec.readTimeout,
    )
}

/** The API routes block for the @@API_ROUTES@@ token: shared shape, one entry per API. */
internal fun apiRoutesToken(specs: Map<String, ApiRouteSpec>): String =
    apiRoutesOf(specs).joinToString("\n\n") { route ->
        buildString {
            appendLine("    location ^~ ${route.publicPath} {")
            appendLine("        set \$${route.upstreamVar} ${route.upstream};")
            appendLine("        rewrite ^${route.publicPath}(.*)\$ /\$1 break;")
            appendLine("        proxy_pass \$${route.upstreamVar};")
            appendLine("        proxy_http_version 1.1;")
            route.readTimeout?.let { appendLine("        proxy_read_timeout $it;") }
            appendLine("        proxy_set_header Host \$host;")
            appendLine("        proxy_set_header X-Real-IP \$remote_addr;")
            appendLine("        proxy_set_header X-Forwarded-For \$remote_addr;")
            appendLine("        proxy_set_header X-Forwarded-Proto \$scheme;")
            appendLine("        proxy_set_header Forwarded \"\";")
            appendLine("        proxy_set_header X-Request-ID \$request_id;")
            append("    }")
        }
    }

/** One entry in the rendered gateway app catalog (deploy/hello/apps.json). */
internal data class GatewayApp(val id: String, val label: String, val path: String)

/**
 * The apps the launcher lists: catalog entries with a [HostApp.label], in
 * catalog order. The path is the gateway override when set (user-web has no
 * basePath but serves at /auth/), else the app's basePath; an entry with a
 * label but no path at all is a catalog mistake, so it fails the render.
 */
internal fun gatewayAppsOf(catalog: AppCatalog): List<GatewayApp> {
    val gateway = GatewayApp("gateway", "Gateway", "/")
    val apps = catalog.buildOrder.mapNotNull { id ->
        val app = catalog.apps.getValue(id)
        if (app.label.isEmpty()) return@mapNotNull null
        val path = app.gatewayPath.ifEmpty { app.basePath }
        if (path.isEmpty()) error("apps.json: app \"" + id + "\" has a label but no basePath or gatewayPath")
        GatewayApp(id, app.label, path)
    }
    return listOf(gateway) + apps
}

/** The catalog as JSON. Hand-built: ids, labels, and paths are catalog text. */
internal fun gatewayAppsJson(apps: List<GatewayApp>): String {
    fun quoted(value: String): String {
        val escaped = value.replace("\\", "\\\\").replace("\"", "\\\"")
        return "\"" + escaped + "\""
    }
    val entries = apps.joinToString(",\n") { app ->
        "  {\"id\": " + quoted(app.id) + ", \"label\": " + quoted(app.label) + ", \"path\": " + quoted(app.path) + "}"
    }
    return "[\n" + entries + "\n]\n"
}

/**
 * The hello-file locations the asset origin serves alongside the apps: the
 * launcher catalog and the gateway favicon, both rendered/copied into
 * deploy/hello. The main server block carries the same two locations in the
 * template by hand.
 */
internal fun helloFileLocations(): List<String> = listOf(
    "",
    "    location = /apps.json {",
    "        root /usr/share/nginx/hello;",
    "        add_header Cache-Control \"no-cache\";",
    "        try_files /apps.json =404;",
    "    }",
    "",
    "    location = /favicon.svg {",
    "        root /usr/share/nginx/hello;",
    "        add_header Cache-Control \"no-cache\";",
    "        try_files /favicon.svg =404;",
    "    }",
)

/** The token name on a `@@NAME@@` line, or null for ordinary lines. */
fun tokenName(line: String): String? {
    val token = line.trim()
    return if (token.startsWith("@@") && token.endsWith("@@") && token.length > 4) {
        token.substring(2, token.length - 2)
    } else {
        null
    }
}

/** Template lines with known tokens substituted (empty values drop the line). */
fun renderLines(template: String, values: Map<String, String>): List<String> = template.split("\n").mapNotNull { line ->
    val value = tokenName(line)?.let { values[it] } ?: return@mapNotNull line
    value.takeIf { it.isNotEmpty() }
}

/** Render deploy/nginx/default.conf from its template; true when the content changed. */
fun Project.renderGateway(): Boolean {
    val env = gatewayEnv()
    val template = file("deploy/nginx/default.conf.template").readText()
    val hosts = splitHosts(env["TLS_HOSTS"] ?: "")
    // The consolidated static apps have no per-app container: the gateway serves
    // them from the object store, so an unset store leaves them with no serving
    // path at all. Fail loudly rather than render a config that 404s them.
    // `down` and `status` still render, so the stack can be stopped without it.
    if (!deployHas("down") && !deployHas("status") && env["S3_BUCKET"].isNullOrBlank()) {
        error(
            "S3_BUCKET is required: the gateway serves every static app from the object " +
                "store, and their per-app containers are gone",
        )
    }
    val output = renderLines(template, gatewayTokens(hosts))
    // An unexpanded `${NAME}` reaches nginx as a variable reference and stops it
    // dead ("unknown ... variable"), taking every route down. Catch it here, with
    // the line, rather than shipping a config that crash-loops the gateway.
    val rendered = output.joinToString("\n")
    val stray = rendered.lineSequence().withIndex()
        .firstOrNull { (_, line) -> "\${" in line && !line.trim().startsWith("#") }
    if (stray != null) {
        error(
            "unexpanded \${...} in the rendered gateway config at line ${stray.index + 1}: " +
                stray.value.trim(),
        )
    }
    val outputFile = file("deploy/nginx/default.conf")
    val changed = !outputFile.exists() || outputFile.readText() != rendered
    outputFile.writeText(rendered)
    // The launcher catalog the umbrella reads at /apps.json. Rendered next to
    // the gateway config so one deploy refreshes both; the gateway image
    // copies deploy/hello/ at build time.
    file("deploy/hello/apps.json").writeText(gatewayAppsJson(gatewayAppsOf(appCatalog)))
    if (hosts.isNotEmpty()) {
        println("==> gateway TLS on for: ${hosts.joinToString(", ")}")
    } else {
        println("==> gateway plain HTTP (TLS_HOSTS empty)")
    }
    return changed
}
