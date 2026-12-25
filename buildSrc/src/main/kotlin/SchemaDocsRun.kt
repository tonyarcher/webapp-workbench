package workbench

import org.gradle.api.Project

/*
 * Schema-docs runner, ported from deploy/schema-docs/run.py: tbls extracts
 * each database (password in PGPASSWORD only, DSN password-free), the Kotlin
 * renderer renders the site, and a stdlib SigV4 client syncs it to S3,
 * deleting only stale objects under the site prefix — a failed database
 * keeps its previously published pages. tbls and S3 calls sit behind seams
 * (tblsRunner, s3Requester) so tests need neither a database nor a store.
 */

const val SCHEMA_DOCS_SERVICE = "schema-docs"
const val SCHEMA_DOCS_DEFAULT_DATABASES = "times_up,stock,calendar,radio,silo,fitness,users,forgejo"

data class SchemaDocsConfig(
    val databases: List<String>,
    val pgHost: String,
    val pgPort: String,
    val pgUser: String,
    val pgPassword: String,
    val s3Bucket: String,
    val s3Prefix: String,
    val s3Region: String,
    val s3Endpoint: String,
    val s3AccessKey: String,
    val s3SecretKey: String,
)

internal fun schemaLog(level: String, msg: String, fields: Map<String, Any?> = emptyMap()) {
    val now = java.time.Instant.now()
    val ts = java.time.format.DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'")
        .withZone(java.time.ZoneOffset.UTC)
        .format(now)
    val record = LinkedHashMap<String, Any?>()
    record["ts"] = ts
    record["level"] = level
    record["msg"] = msg
    record["service"] = SCHEMA_DOCS_SERVICE
    record.putAll(fields)
    println(groovy.json.JsonOutput.toJson(record))
}

/** Read the run configuration from the environment; fail without a bucket. */
internal fun loadSchemaDocsConfig(env: Map<String, String> = System.getenv()): SchemaDocsConfig {
    val bucket = env["S3_BUCKET"]?.trim().orEmpty()
    if (bucket.isEmpty()) error("S3_BUCKET is required: schema docs publish to the object store")
    val prefix = env["S3_PREFIX"]?.trim()?.trim('/') ?: ""
    val sitePrefix = if (prefix.isNotEmpty()) "$prefix/schema-docs" else "schema-docs"
    val databases = (env["SCHEMA_DOCS_DATABASES"] ?: SCHEMA_DOCS_DEFAULT_DATABASES)
        .split(",").map { it.trim() }.filter { it.isNotEmpty() }
    return SchemaDocsConfig(
        databases = databases,
        // Host-side generation reaches Postgres only via the loopback-published
        // port (compose `ports` + tunnel forward); the compose DNS name
        // `postgres` resolves nowhere on the host.
        pgHost = env["POSTGRES_HOST"] ?: "127.0.0.1",
        pgPort = env["POSTGRES_PORT"] ?: "15432",
        pgUser = env["POSTGRES_USER"] ?: "rss",
        pgPassword = env["POSTGRES_PASSWORD"] ?: "rss",
        s3Bucket = bucket,
        s3Prefix = sitePrefix,
        s3Region = env["S3_REGION"]?.takeIf { it.isNotEmpty() } ?: "us-east-1",
        s3Endpoint = env["S3_ENDPOINT"]?.trim()?.trimEnd('/') ?: "",
        s3AccessKey = env["S3_ACCESS_KEY"]?.takeIf { it.isNotEmpty() } ?: env["AWS_ACCESS_KEY_ID"] ?: "",
        s3SecretKey = env["S3_SECRET_KEY"]?.takeIf { it.isNotEmpty() } ?: env["AWS_SECRET_ACCESS_KEY"] ?: "",
    )
}

private fun percentEncode(value: String, keepSlash: Boolean): String {
    val out = StringBuilder()
    for (byte in value.toByteArray(Charsets.UTF_8)) {
        val b = byte.toInt() and 0xFF
        val ch = b.toChar()
        val unreserved =
            ch in 'A'..'Z' || ch in 'a'..'z' || ch in '0'..'9' || ch == '-' || ch == '_' || ch == '.' || ch == '~'
        if (unreserved || (keepSlash && ch == '/')) {
            out.append(ch)
        } else {
            out.append('%').append(String.format("%02X", b))
        }
    }
    return out.toString()
}

internal fun urlQuote(value: String): String = percentEncode(value, keepSlash = false)

/** The tbls Postgres DSN (password-free; it travels in PGPASSWORD). */
internal fun schemaDsn(config: SchemaDocsConfig, database: String): String {
    val user = urlQuote(config.pgUser)
    val host = urlQuote(config.pgHost)
    return "postgres://$user@$host:${config.pgPort}/$database?sslmode=disable"
}

/** Blank one secret (raw or URL-quoted) out of any text bound for a log. */
internal fun schemaRedact(text: String, secret: String): String {
    if (secret.isEmpty()) return text
    return text.replace(secret, "***").replace(urlQuote(secret), "***")
}

data class TblsResult(val code: Int, val stdout: String, val stderr: String)

/** tbls seam: tests substitute a fake (including the timeout-returns-null path). */
var tblsRunner: (SchemaDocsConfig, List<String>) -> TblsResult? = { config, args ->
    realRunTbls(config, args)
}

private fun realRunTbls(config: SchemaDocsConfig, args: List<String>): TblsResult? {
    val result = runCapture(
        null,
        listOf("tbls") + args,
        env = mapOf("PGPASSWORD" to config.pgPassword),
        timeoutSeconds = 300,
    )
    if (result.code == -1) {
        val detail = result.stderr.trim()
        schemaLog(
            "error",
            if (detail.isEmpty()) "tbls timed out" else "tbls failed to start",
            mapOf("args" to args.take(3).joinToString(" "), "err" to detail),
        )
        return null
    }
    return TblsResult(result.code, result.stdout, result.stderr)
}

internal fun runTbls(config: SchemaDocsConfig, args: List<String>): TblsResult? = tblsRunner(config, args)

/** Extract one database's schema as tbls JSON, or null (logged) on failure. */
internal fun fetchSchema(config: SchemaDocsConfig, database: String): Map<*, *>? {
    val result = runTbls(config, listOf("out", "-t", "json", schemaDsn(config, database)))
    if (result == null || result.code != 0) {
        val err = if (result == null) "" else schemaRedact(result.stderr.trim(), config.pgPassword)
        schemaLog("error", "tbls failed", mapOf("database" to database, "err" to err.takeLast(300)))
        return null
    }
    return groovy.json.JsonSlurper().parseText(result.stdout) as? Map<*, *>
}

/** Best-effort ER diagram: SVG bytes when tbls emits one, else Mermaid text. */
internal fun fetchDiagram(config: SchemaDocsConfig, database: String): Pair<ByteArray?, String> {
    val svg = runTbls(config, listOf("out", "-t", "svg", schemaDsn(config, database)))
    if (svg != null && svg.code == 0 && svg.stdout.trimStart().startsWith("<")) {
        return svg.stdout.toByteArray() to ""
    }
    val mermaid = runTbls(config, listOf("out", "-t", "mermaid", schemaDsn(config, database)))
    if (mermaid != null && mermaid.code == 0) return null to mermaid.stdout
    return null to ""
}

// --- S3 (stdlib SigV4, path-style against an endpoint, virtual-host on AWS) --

/** The request URL for one object (or bucket listing when key is empty). */
internal fun schemaObjectUrl(config: SchemaDocsConfig, key: String = "", query: String = ""): String {
    val quoted = percentEncode(key, keepSlash = true)
    val base = if (config.s3Endpoint.isNotEmpty()) {
        "${config.s3Endpoint}/${config.s3Bucket}"
    } else {
        "https://${config.s3Bucket}.s3.${config.s3Region}.amazonaws.com"
    }
    val url = if (quoted.isNotEmpty()) "$base/$quoted" else base
    return if (query.isNotEmpty()) "$url?$query" else url
}

/** SigV4 canonical query: percent-encoded pairs sorted by name, then value. */
internal fun canonicalQueryString(query: String): String {
    if (query.isEmpty()) return ""
    val pairs = query.split("&").filter { it.isNotEmpty() }.map { part ->
        val name = part.substringBefore("=")
        val value = if ("=" in part) part.substringAfter("=") else ""
        java.net.URLDecoder.decode(name, Charsets.UTF_8) to java.net.URLDecoder.decode(value, Charsets.UTF_8)
    }.sortedWith(compareBy<Pair<String, String>> { it.first }.thenBy { it.second })
    return pairs.joinToString("&") { (name, value) -> "${urlQuote(name)}=${urlQuote(value)}" }
}

private fun hmacSha256(key: ByteArray, data: String): ByteArray {
    val mac = javax.crypto.Mac.getInstance("HmacSHA256")
    mac.init(javax.crypto.spec.SecretKeySpec(key, "HmacSHA256"))
    return mac.doFinal(data.toByteArray(Charsets.UTF_8))
}

/** SigV4 Authorization headers for one request (empty creds sign unsigned). */
internal fun schemaSignHeaders(
    config: SchemaDocsConfig,
    method: String,
    url: String,
    body: ByteArray,
    now: java.time.Instant = java.time.Instant.now(),
): Map<String, String> {
    val zone = java.time.ZoneOffset.UTC
    val amzDate = java.time.format.DateTimeFormatter.ofPattern("yyyyMMdd'T'HHmmss'Z'").withZone(zone).format(now)
    val dateStamp = java.time.format.DateTimeFormatter.ofPattern("yyyyMMdd").withZone(zone).format(now)
    val uri = java.net.URI(url)
    val payloadHash = java.security.MessageDigest.getInstance("SHA-256").digest(body)
        .joinToString("") { "%02x".format(it) }
    val canonicalUri = uri.rawPath?.ifEmpty { "/" } ?: "/"
    val canonicalQuery = canonicalQueryString(uri.rawQuery ?: "")
    val signed = "host;x-amz-content-sha256;x-amz-date"
    val canonical = listOf(
        method,
        canonicalUri,
        canonicalQuery,
        "host:${uri.rawAuthority}\nx-amz-content-sha256:$payloadHash\nx-amz-date:$amzDate",
        "",
        signed,
        payloadHash,
    ).joinToString("\n")
    val scope = "$dateStamp/${config.s3Region}/s3/aws4_request"
    val digest = java.security.MessageDigest.getInstance("SHA-256").digest(canonical.toByteArray(Charsets.UTF_8))
        .joinToString("") { "%02x".format(it) }
    val toSign = "AWS4-HMAC-SHA256\n$amzDate\n$scope\n$digest"
    val headers = mutableMapOf(
        "x-amz-content-sha256" to payloadHash,
        "x-amz-date" to amzDate,
    )
    if (config.s3AccessKey.isEmpty()) return headers
    val kDate = hmacSha256(("AWS4" + config.s3SecretKey).toByteArray(Charsets.UTF_8), dateStamp)
    val kRegion = hmacSha256(kDate, config.s3Region)
    val kService = hmacSha256(kRegion, "s3")
    val kSigning = hmacSha256(kService, "aws4_request")
    val signature = hmacSha256(kSigning, toSign).joinToString("") { "%02x".format(it) }
    headers["Authorization"] =
        "AWS4-HMAC-SHA256 Credential=${config.s3AccessKey}/$scope, SignedHeaders=$signed, Signature=$signature"
    return headers
}

/** S3 request seam: tests substitute paginated fakes. */
var s3Requester: (SchemaDocsConfig, String, String, ByteArray, String, String) -> ByteArray =
    { config, method, key, body, query, contentType -> realS3Request(config, method, key, body, query, contentType) }

private fun realS3Request(
    config: SchemaDocsConfig,
    method: String,
    key: String,
    body: ByteArray,
    query: String,
    contentType: String,
): ByteArray {
    val url = schemaObjectUrl(config, key, query)
    val connection = (java.net.URI.create(url).toURL().openConnection() as java.net.HttpURLConnection).apply {
        requestMethod = method
        connectTimeout = 60000
        readTimeout = 60000
        schemaSignHeaders(config, method, url, body).forEach { (name, value) -> setRequestProperty(name, value) }
        if (contentType.isNotEmpty()) setRequestProperty("Content-Type", contentType)
        if (body.isNotEmpty()) {
            doOutput = true
            outputStream.write(body)
        }
    }
    val stream = if (connection.responseCode in 200..299) connection.inputStream else connection.errorStream
    val bytes = stream?.readBytes() ?: ByteArray(0)
    check(connection.responseCode in 200..299) {
        "S3 $method $key failed with HTTP ${connection.responseCode}: ${bytes.decodeToString().take(300)}"
    }
    return bytes
}

internal fun s3Request(
    config: SchemaDocsConfig,
    method: String,
    key: String,
    body: ByteArray = ByteArray(0),
    query: String = "",
    contentType: String = "",
): ByteArray = s3Requester(config, method, key, body, query, contentType)

/** Every object key already stored under the site prefix (paginated). */
internal fun schemaListKeys(config: SchemaDocsConfig): List<String> {
    val keys = mutableListOf<String>()
    var token = ""
    val namespace = "http://s3.amazonaws.com/doc/2006-03-01/"
    while (true) {
        val params = mutableListOf("list-type" to "2", "prefix" to (config.s3Prefix + "/"))
        if (token.isNotEmpty()) params.add("continuation-token" to token)
        val rawQuery = params.joinToString("&") { (name, value) -> "${urlQuote(name)}=${urlQuote(value)}" }
        val query = canonicalQueryString(rawQuery)
        val body = s3Request(config, "GET", "", query = query)
        val factory = javax.xml.parsers.DocumentBuilderFactory.newInstance().apply { isNamespaceAware = true }
        val document = factory.newDocumentBuilder().parse(body.inputStream())
        val keyNodes = document.getElementsByTagNameNS(namespace, "Key")
        for (i in 0 until keyNodes.length) {
            keys.add(keyNodes.item(i).textContent ?: "")
        }
        fun findText(tag: String): String {
            val nodes = document.getElementsByTagNameNS(namespace, tag)
            return if (nodes.length > 0) nodes.item(0).textContent ?: "" else ""
        }
        if (findText("IsTruncated") != "true") return keys
        token = findText("NextContinuationToken")
    }
}

internal fun schemaContentTypeFor(name: String): String = when {
    name.endsWith(".svg") -> "image/svg+xml"
    name.endsWith(".json") -> "application/json"
    name.endsWith(".js") -> "application/javascript"
    else -> "text/html; charset=utf-8"
}

/** Objects to delete: under prefix/ only, not republished, not a failed db's. */
internal fun schemaStaleKeys(
    existing: List<String>,
    files: Map<String, *>,
    failed: List<String>,
    prefix: String,
): List<String> {
    val keep = mutableSetOf<String>()
    files.keys.forEach { keep.add(prefix + it) }
    for (database in failed) {
        for (suffix in listOf(".html", ".svg", ".json")) keep.add("$prefix$database$suffix")
    }
    val preservedPrefixes = failed.map { "$prefix$it--" }
    return existing.filter { key ->
        key.startsWith(prefix) && key !in keep && preservedPrefixes.none { key.startsWith(it) }
    }
}

/** Upload every file, then delete stale objects under the site prefix only. */
internal fun schemaSyncSite(config: SchemaDocsConfig, files: Map<String, ByteArray>, failed: List<String>) {
    val prefix = config.s3Prefix + "/"
    for ((name, data) in files.toSortedMap()) {
        s3Request(config, "PUT", prefix + name, data, contentType = schemaContentTypeFor(name))
        schemaLog("info", "published", mapOf("key" to prefix + name, "bytes" to data.size))
    }
    for (key in schemaStaleKeys(schemaListKeys(config), files, failed, prefix)) {
        s3Request(config, "DELETE", key)
        schemaLog("info", "removed stale", mapOf("key" to key))
    }
}

/** Extract and render every database; returns (files, failed databases). */
internal fun schemaBuildFiles(
    config: SchemaDocsConfig,
    explorerFiles: Map<String, ByteArray>,
): Pair<Map<String, ByteArray>, List<String>> {
    val schemas = LinkedHashMap<String, Map<*, *>>()
    val diagrams = mutableMapOf<String, Map<String, String>>()
    val files = LinkedHashMap<String, ByteArray>()
    val failed = mutableListOf<String>()
    for (database in config.databases) {
        val schema = fetchSchema(config, database)
        if (schema == null) {
            failed.add(database)
            continue
        }
        schemas[database] = schema
        val (svg, mermaid) = fetchDiagram(config, database)
        diagrams[database] = mapOf("svg" to if (svg != null) "1" else "", "mermaid" to mermaid)
        if (svg != null) files["$database.svg"] = svg
    }
    val generatedAt = java.time.format.DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ss'Z'")
        .withZone(java.time.ZoneOffset.UTC)
        .format(java.time.Instant.now())
    val useExplorer = "explorer/schema-explorer.js" in explorerFiles
    check(useExplorer) { "explorer bundle missing; run ./gradlew buildSchemaExplorer first" }
    val scriptSrc = "explorer/schema-explorer.js"
    for ((name, text) in schemaRenderSite(schemas, generatedAt, diagrams, graphScriptSrc = scriptSrc)) {
        files[name] = text.toByteArray(Charsets.UTF_8)
    }
    for ((database, schema) in schemas) {
        files["$database.json"] = groovy.json.JsonOutput.prettyPrint(
            groovy.json.JsonOutput.toJson(schema),
        ).toByteArray(Charsets.UTF_8)
    }
    files.putAll(explorerFiles)
    return files to failed
}

/** Generate the site, publish it, and exit nonzero if any database failed. */
internal fun runSchemaDocsGeneration(config: SchemaDocsConfig, explorerFiles: Map<String, ByteArray>): Int {
    schemaLog(
        "info",
        "generating",
        mapOf("databases" to config.databases.joinToString(","), "prefix" to config.s3Prefix),
    )
    val (files, failed) = schemaBuildFiles(config, explorerFiles)
    // Total failure publishes nothing: an index rendered from zero databases
    // would clobber the last good one while per-database pages survive.
    if (config.databases.isNotEmpty() && failed.size >= config.databases.size) {
        schemaLog("error", "all databases failed; nothing published", mapOf("failed" to failed.joinToString(",")))
        return 1
    }
    if (files.isEmpty()) {
        schemaLog("error", "nothing to publish")
        return 1
    }
    try {
        schemaSyncSite(config, files, failed)
    } catch (error: Exception) {
        schemaLog("error", "publish failed", mapOf("err" to (error.message ?: error.toString())))
        return 1
    }
    schemaLog("info", "done", mapOf("files" to files.size, "failed" to failed.joinToString(",")))
    return if (failed.isEmpty()) 0 else 1
}

/** Gradle entry point: read the explorer bundle, then generate and publish. */
fun Project.runSchemaDocs(fromEnv: Map<String, String>? = null): Int {
    // Manual runs read deploy/.env (via gatewayEnv) like the deploy task does;
    // an explicit env map (tests) wins when given.
    val config = loadSchemaDocsConfig(fromEnv ?: gatewayEnv())
    val explorerFiles = schemaExplorerFiles(rootDir)
    return runSchemaDocsGeneration(config, explorerFiles)
}

/** Explorer bundle files to publish under explorer/, or empty when not built. */
internal fun schemaExplorerFiles(root: java.io.File): Map<String, ByteArray> {
    val bundleDir = java.io.File(root, "apps/schema-docs/explorer/build/kotlin-webpack/js/productionExecutable")
    if (!bundleDir.isDirectory) return emptyMap()
    val files = mutableMapOf<String, ByteArray>()
    bundleDir.walkTopDown()
        .filter { it.isFile }
        .sortedBy { it.path }
        .forEach { file ->
            val rel = file.relativeTo(bundleDir).invariantSeparatorsPath
            files["explorer/$rel"] = file.readBytes()
        }
    return files
}
