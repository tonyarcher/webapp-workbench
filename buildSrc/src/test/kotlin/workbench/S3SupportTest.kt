package workbench

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class S3SupportTest {
    /** A reader-shaped descriptor for the block-rendering tests. */
    private fun readerApp(apiBase: String): S3App = S3App(
        id = "times-up",
        basePath = "/times-up/",
        distDir = "apps/times-up/app/dist",
        apiBase = apiBase,
        manifest = "manifest.webmanifest",
        swJs = true,
        icons = listOf("favicon.svg", "icon-192.png", "icon-512.png"),
    )

    @Test
    fun s3KeyPrefixJoinsPrefixAndBasePath() {
        assertEquals("apps/times-up", s3KeyPrefix("apps", "/times-up/"))
        assertEquals("times-up", s3KeyPrefix("", "/times-up/"))
        assertEquals("apps", s3KeyPrefix("apps", ""))
        assertEquals("", s3KeyPrefix("", ""))
    }

    @Test
    fun metaProxyIsEmittedForTheAppOnBothOrigins() {
        val env = mapOf("ASSETS_HOST" to "assets.example.com", "S3_BUCKET" to "workbench-assets")
        val clip = S3App(
            id = "clipstack",
            basePath = "/clipstack/",
            distDir = "apps/clipstack/dist",
            apiBase = "",
            manifest = "manifest.webmanifest",
            swJs = true,
            icons = listOf("icon.svg"),
        )
        val gateway = appLocationsToken(listOf(clip), env)
        val assets = assetServerBlock(listOf(clip), env, false, false)
        for (block in listOf(gateway, assets)) {
            // Digits-only capture: the route is one upstream path, never an open proxy.
            assertTrue(block.contains("location ~ \"^/clipstack/meta/([0-9]{6,32})\$\" {"), block)
            assertTrue(block.contains("set \$upstream_meta https://www.tiktok.com;"), block)
            assertTrue(block.contains("proxy_pass \$upstream_meta/@x/video/\$1;"), block)
            assertTrue(block.contains("proxy_ssl_server_name on;"), block)
            // Variable proxy_pass sends no usable Host/SNI by itself; TikTok's edge 502s without them.
            assertTrue(block.contains("proxy_set_header Host www.tiktok.com;"), block)
            assertTrue(block.contains("proxy_ssl_name www.tiktok.com;"), block)
            assertTrue(block.contains("proxy_http_version 1.1;"), block)
            assertTrue(block.contains("proxy_buffer_size 32k;"), block)
            assertTrue(block.contains("proxy_buffers 16 32k;"), block)
            // The meta proxy is a proxied location too: same trust-boundary rule.
            assertTrue(block.contains("proxy_set_header X-Forwarded-For \$remote_addr;"), block)
            assertTrue(block.contains("proxy_set_header Forwarded \"\";"), block)
            assertTrue(block.contains("proxy_busy_buffers_size 64k;"), block)
        }
    }

    @Test
    fun proxiedLocationsSanitizeForwardedHeaders() {
        val block = appLocationsToken(listOf(readerApp("")), mapOf("S3_BUCKET" to "workbench-assets"))
        assertTrue(block.contains("proxy_set_header X-Forwarded-For \$remote_addr;"), block)
        assertTrue(block.contains("proxy_set_header Forwarded \"\";"), block)
        assertFalse(block.contains("\$proxy_add_x_forwarded_for"), block)
    }

    @Test
    fun metaProxyIsOnlyEmittedForItsApp() {
        val env = mapOf("S3_BUCKET" to "workbench-assets")
        val block = appLocationsToken(listOf(readerApp("")), env)
        assertFalse(block.contains("upstream_meta"), block)
    }

    @Test
    fun s3SyncCommandOmitsEndpointWhenBlank() {
        assertEquals(
            listOf("aws", "s3", "sync", "dist", "s3://bucket/apps/times-up", "--delete"),
            s3SyncCommand("bucket", "apps/times-up", "dist"),
        )
        assertEquals(
            listOf("aws", "s3", "sync", "dist", "s3://bucket/apps/times-up", "--delete"),
            s3SyncCommand("bucket", "apps/times-up", "dist", ""),
        )
    }

    @Test
    fun s3SyncCommandAddsEndpointUrlWhenSet() {
        assertEquals(
            listOf(
                "aws",
                "s3",
                "sync",
                "dist",
                "s3://bucket/apps/times-up",
                "--delete",
                "--endpoint-url",
                "http://seaweedfs:8333",
            ),
            s3SyncCommand("bucket", "apps/times-up", "dist", "http://seaweedfs:8333"),
        )
    }

    @Test
    fun s3StorePathJoinsBucketAndKey() {
        assertEquals("bucket/apps/times-up", s3StorePath("bucket", "apps", "/times-up/"))
        assertEquals("times-up", s3StorePath("", "", "/times-up/"))
    }

    @Test
    fun assetServerBlockIsEmptyWithoutAssetsHost() {
        assertEquals("", assetServerBlock(emptyList(), emptyMap(), false, false))
    }

    @Test
    fun assetServerBlockServesTheStoreUnderTheAppBasePath() {
        val env = mapOf(
            "ASSETS_HOST" to "assets.example.com",
            "TIMES_UP_API_BASE" to "https://api.example.com",
            "S3_BUCKET" to "workbench-assets",
            "S3_PREFIX" to "apps",
        )
        val block = assetServerBlock(listOf(readerApp("https://api.example.com")), env, false, false)
        assertTrue(block.contains("server_name assets.example.com;"), block)
        // Static files, including the PWA files, come from the store.
        assertTrue(block.contains("location ^~ /times-up/assets/"), block)
        assertTrue(block.contains("location = /times-up/sw.js"), block)
        assertTrue(block.contains("location = /times-up/manifest.webmanifest"), block)
        assertTrue(block.contains("rewrite ^/times-up/(.*)\$ /workbench-assets/apps/times-up/\$1 break;"), block)
        assertTrue(block.contains("set \$upstream_store http://seaweedfs:8333;"), block)
        assertTrue(block.contains("proxy_pass \$upstream_store;"), block)
        // The document is Vite's static index.html from the store.
        assertTrue(block.contains("location = /times-up/"), block)
        assertTrue(block.contains("rewrite ^ /workbench-assets/apps/times-up/index.html break;"), block)
        assertTrue(block.contains("Cache-Control \"public, max-age=31536000, immutable\";"), block)
        assertTrue(block.contains("Cache-Control \"no-cache\";"), block)
        assertTrue(block.contains("script-src 'self';"), block)
        // times-up binds Lit style attributes in its virtualized list, so
        // the style-src default carries 'unsafe-inline' (see CspPolicy.Emit).
        assertTrue(block.contains("style-src 'self' 'unsafe-inline';"), block)
        assertTrue(block.contains("connect-src https://api.example.com"), block)
        assertTrue(block.contains("limit_conn connperip 30;"), block)
        assertTrue(block.contains("limit_req zone=perip burst=100 nodelay;"), block)
        assertFalse(block.contains("listen 443 ssl;"), block)
    }

    @Test
    fun assetServerBlockIsEmptyWithoutABucket() {
        // An asset host with no bucket has no store to front: emit nothing rather
        // than a block that rewrites to the wrong key.
        assertEquals("", assetServerBlock(emptyList(), mapOf("ASSETS_HOST" to "assets.example.com"), false, false))
    }

    @Test
    fun assetServerBlockHonorsTlsAndRedirect() {
        val env = mapOf("ASSETS_HOST" to "assets.example.com", "S3_BUCKET" to "workbench-assets")
        val apps = listOf(readerApp(""))
        val tls = assetServerBlock(apps, env, true, false)
        assertTrue(tls.contains("listen 80;"), tls)
        assertTrue(tls.contains("listen 443 ssl;"), tls)
        assertTrue(tls.contains("ssl_certificate /etc/nginx/certs/leaf.crt;"), tls)
        assertTrue(!tls.contains("ssl_ecdh_curve"), tls)
        assertTrue(tls.contains("ssl_prefer_server_ciphers on;"), tls)
        val redirect = assetServerBlock(apps, env, true, true)
        assertFalse(redirect.contains("listen 80;"), redirect)
        assertTrue(redirect.contains("listen 443 ssl;"), redirect)
    }

    @Test
    fun assetServerBlockEmitsOneBlockPerApp() {
        val env = mapOf(
            "ASSETS_HOST" to "assets.example.com",
            "S3_BUCKET" to "workbench-assets",
            "S3_PREFIX" to "apps",
        )
        val baseball = S3App(
            id = "baseball",
            basePath = "/baseball/",
            distDir = "apps/baseball/dist",
            apiBase = "",
            manifest = "manifest.json",
            swJs = true,
            icons = listOf("favicon.svg", "icons.svg"),
        )
        // sloan ships no PWA files, so it gets only assets plus a document.
        val sloan = S3App(
            id = "sloan",
            basePath = "/sloan/",
            distDir = "apps/sloan/app/dist",
            apiBase = "",
        )
        val block = assetServerBlock(listOf(baseball, sloan), env, false, false)
        // One server block, two apps' location sets.
        assertTrue(block.contains("location ^~ /baseball/assets/"), block)
        assertTrue(block.contains("location = /baseball/manifest.json"), block)
        assertTrue(block.contains("location = /baseball/sw.js"), block)
        assertTrue(block.contains("rewrite ^/baseball/(.*)\$ /workbench-assets/apps/baseball/\$1 break;"), block)
        assertTrue(block.contains("location ^~ /sloan/assets/"), block)
        assertTrue(block.contains("location = /sloan/"), block)
        // baseball is client-only, so it emits no connect-src; sloan
        // reaches its document origin ('self') for BASE_URL-relative calls and
        // its identity token endpoint, so it emits connect-src 'self' (with no
        // API origin named here).
        assertFalse(block.contains("connect-src https://"), block)
        assertTrue(block.contains("connect-src 'self';"), block)
    }

    @Test
    fun assetServerBlockWidensFontsForClientOnlyApps() {
        val env = mapOf(
            "ASSETS_HOST" to "assets.example.com",
            "S3_BUCKET" to "workbench-assets",
        )
        val baseball = S3App(
            id = "baseball",
            basePath = "/baseball/",
            distDir = "apps/baseball/dist",
            apiBase = "",
        )
        val block = assetServerBlock(listOf(baseball), env, false, false)
        // 'unsafe-inline' because baseball binds Lit style attributes
        // (game-shell's event log, plate-scene); the fonts widen further.
        assertTrue(block.contains("style-src 'self' 'unsafe-inline' https://fonts.googleapis.com;"), block)
        assertTrue(block.contains("font-src https://fonts.gstatic.com;"), block)
        assertFalse(block.contains("connect-src"), block)
        assertFalse(block.contains("media-src"), block)
    }

    @Test
    fun assetServerBlockConnectsReaderToApiAndSelf() {
        val env = mapOf(
            "ASSETS_HOST" to "assets.example.com",
            "TIMES_UP_API_BASE" to "https://api.example.com",
            "S3_BUCKET" to "workbench-assets",
        )
        val block = assetServerBlock(listOf(readerApp("https://api.example.com")), env, false, false)
        assertTrue(
            block.contains(
                "connect-src https://api.example.com 'self';",
            ),
            block,
        )
    }

    @Test
    fun assetServerBlockOmitsCspWhenOriginsCannotBeStated() {
        val env = mapOf(
            "ASSETS_HOST" to "assets.example.com",
            "S3_BUCKET" to "workbench-assets",
        )
        val apps = listOf(
            S3App("eightball", "/eightball/", "apps/eightball/dist", ""),
            S3App("clipstack", "/clipstack/", "apps/clipstack/dist", ""),
        )
        val block = assetServerBlock(apps, env, false, false)
        // Each document location still exists, but none carries a CSP header.
        assertTrue(block.contains("location = /eightball/"), block)
        assertTrue(block.contains("location = /clipstack/"), block)
        assertFalse(block.contains("Content-Security-Policy"), block)
    }

    @Test
    fun assetServerBlockConnectsEachApiBackedAppToItsOwnOrigin() {
        val env = mapOf(
            "ASSETS_HOST" to "assets.example.com",
            "S3_BUCKET" to "workbench-assets",
        )
        val apps = listOf(
            S3App("sloan", "/sloan/", "apps/sloan/app/dist", "https://api.example.com/sloan/api"),
            S3App("fitness", "/fitness/", "apps/fitness/dist", "https://api.example.com/fitness/api"),
            S3App(
                "radio-station",
                "/radio-station/",
                "apps/radio-station/dist",
                "https://api.example.com/radio-station/api",
            ),
        )
        val block = assetServerBlock(apps, env, false, false)
        // Each app's API origin leads its connect-src, with 'self' for the
        // document-origin calls. A path-bearing source carries a trailing
        // slash, or CSP3 matches it exactly and blocks everything beneath it.
        assertTrue(
            block.contains("connect-src https://api.example.com/sloan/api/ 'self';"),
            block,
        )
        assertTrue(
            block.contains("connect-src https://api.example.com/fitness/api/ 'self';"),
            block,
        )
        assertTrue(
            block.contains("connect-src https://api.example.com/radio-station/api/ 'self';"),
            block,
        )
    }

    @Test
    fun apiBaseEnvKeyMapsEachApiBackedApp() {
        assertEquals("TIMES_UP_API_BASE", apiBaseEnvKey("times-up"))
        assertEquals("SLOAN_API_BASE", apiBaseEnvKey("sloan"))
        assertEquals("FITNESS_API_BASE", apiBaseEnvKey("fitness"))
        assertEquals("RADIO_API_BASE", apiBaseEnvKey("radio-station"))
        assertEquals("CALENDAR_SYNC_API_BASE", apiBaseEnvKey("calendar-sync"))
        assertEquals("EIGHTBALL_API_BASE", apiBaseEnvKey("eightball"))
        assertNull(apiBaseEnvKey("baseball"))
    }

    @Test
    fun timesUpApiBaseFallsBackToLegacyPublicBaseAndRewritesPath() {
        assertEquals(
            "https://api.example.com/times-up/api",
            apiBaseFromEnv(
                "times-up",
                mapOf("PUBLIC_API_BASE" to "https://api.example.com/rss-reader/api"),
            ),
        )
    }

    @Test
    fun timesUpApiBasePrefersTheNewKeyEvenWhenEmpty() {
        assertEquals(
            "https://api.example.com/times-up/api",
            apiBaseFromEnv(
                "times-up",
                mapOf(
                    "TIMES_UP_API_BASE" to "https://api.example.com/times-up/api",
                    "PUBLIC_API_BASE" to "https://old.example/rss-reader/api",
                ),
            ),
        )
        assertEquals(
            "",
            apiBaseFromEnv(
                "times-up",
                mapOf(
                    "TIMES_UP_API_BASE" to "",
                    "PUBLIC_API_BASE" to "https://old.example/rss-reader/api",
                ),
            ),
        )
    }

    @Test
    fun appConfigJsonRendersAndEscapes() {
        assertEquals("""{"apiBase":"","identityBase":""}""", appConfigJson("", ""))
        assertEquals(
            """{"apiBase":"https://api.example.com","identityBase":""}""",
            appConfigJson("https://api.example.com", ""),
        )
        assertEquals("""{"apiBase":"a\"b","identityBase":""}""", appConfigJson("a\"b", ""))
    }

    @Test
    fun appConfigJsonCarriesTheIdentityBase() {
        assertEquals(
            """{"apiBase":"https://api.example.com","identityBase":"https://gw.example.com/user-api"}""",
            appConfigJson("https://api.example.com", "https://gw.example.com/user-api"),
        )
    }

    @Test
    fun expandEnvResolvesAPlaceholderAgainstTheSeed() {
        val env = mapOf("PUBLIC_ORIGIN" to "https://host.example")
        assertEquals("https://host.example/user-api", expandEnv("\${PUBLIC_ORIGIN}/user-api", env))
        assertEquals("https://literal.example/user-api", expandEnv("https://literal.example/user-api", env))
        // An unknown name is left as written rather than silently blanked.
        assertEquals("\${MISSING}/x", expandEnv("\${MISSING}/x", env))
    }

    @Test
    fun renderAppConfigReplacesTheBlockAndKeepsEverythingElse() {
        val html = """
            <!doctype html>
            <html>
            <head><script id="app-config" type="application/json">{"apiBase":""}</script></head>
            <body><script src="/assets/app.js" type="module"></script></body>
            </html>
        """.trimIndent()
        val rendered = renderAppConfig(html, "https://api.example.com", "https://gw.example.com/user-api")
        assertTrue(rendered.contains("\"apiBase\":\"https://api.example.com\""), rendered)
        assertTrue(rendered.contains("\"identityBase\":\"https://gw.example.com/user-api\""), rendered)
        assertTrue(rendered.contains("""<script src="/assets/app.js" type="module"></script>"""), rendered)
        assertFalse(rendered.contains("""{"apiBase":""}"""), rendered)
    }

    @Test
    fun renderAppConfigIsANoopWithoutTheBlock() {
        val html = "<html><body>no config</body></html>"
        assertEquals(html, renderAppConfig(html, "https://api.example.com", "https://gw.example.com/user-api"))
    }

    @Test
    fun s3CopyCommandUploadsTheDocumentOverIndexHtml() {
        assertEquals(
            listOf("aws", "s3", "cp", "rendered.html", "s3://bucket/apps/times-up/index.html"),
            s3CopyCommand("bucket", "apps/times-up", "rendered.html"),
        )
        assertEquals(
            listOf(
                "aws",
                "s3",
                "cp",
                "rendered.html",
                "s3://bucket/apps/times-up/index.html",
                "--endpoint-url",
                "http://seaweedfs:8333",
            ),
            s3CopyCommand("bucket", "apps/times-up", "rendered.html", "http://seaweedfs:8333"),
        )
    }

    @Test
    fun mcCopyCommandUploadsTheDocumentOverIndexHtml() {
        assertEquals(
            listOf("mc", "cp", "rendered.html", "workbench/bucket/apps/times-up/index.html"),
            mcCopyCommand("workbench", "bucket", "apps/times-up", "rendered.html"),
        )
    }

    @Test
    fun publishToolPrefersMcWhenCredsAvailableElseAws() {
        val dir = java.nio.file.Files.createTempDirectory("path").toFile()
        try {
            assertEquals(PublishTool.NONE, publishTool(dir.absolutePath, "Linux"))
            java.io.File(dir, "mc").createNewFile()
            assertEquals(PublishTool.MC, publishTool(dir.absolutePath, "Linux"))
            java.io.File(dir, "aws").createNewFile()
            assertEquals(PublishTool.AWS, publishTool(dir.absolutePath, "Linux"))
            assertEquals(PublishTool.MC, publishTool(dir.absolutePath, "Linux", mcCredsAvailable = true))
        } finally {
            dir.deleteRecursively()
        }
    }

    @Test
    fun publishToolLooksForExeOnWindows() {
        val dir = java.nio.file.Files.createTempDirectory("path").toFile()
        try {
            java.io.File(dir, "mc").createNewFile()
            assertEquals(PublishTool.NONE, publishTool(dir.absolutePath, "Windows 10"))
            java.io.File(dir, "mc.exe").createNewFile()
            assertEquals(PublishTool.MC, publishTool(dir.absolutePath, "Windows 10"))
        } finally {
            dir.deleteRecursively()
        }
    }

    @Test
    fun publishToolIgnoresAnEmptyPath() {
        assertEquals(PublishTool.NONE, publishTool(null, "Linux"))
        assertEquals(PublishTool.NONE, publishTool("", "Linux"))
    }

    @Test
    fun mcMirrorCommandMirrorsWithDelete() {
        assertEquals(
            listOf("mc", "mirror", "--overwrite", "--remove", "dist", "workbench/bucket/apps/times-up"),
            mcMirrorCommand("workbench", "bucket", "apps/times-up", "dist"),
        )
    }

    @Test
    fun mcHostEnvCarriesEndpointAndCredentials() {
        assertEquals(
            mapOf("MC_HOST_workbench" to "http://key:secret@localhost:9000"),
            mcHostEnv("workbench", "http://localhost:9000", "key", "secret"),
        )
        assertEquals(
            mapOf("MC_HOST_workbench" to "https://k:s@seaweedfs:8333"),
            mcHostEnv("workbench", "https://seaweedfs:8333/", "k", "s"),
        )
    }

    @Test
    fun s3MakeBucketCommandAddsEndpointUrlWhenSet() {
        assertEquals(
            listOf("aws", "s3", "mb", "s3://bucket"),
            s3MakeBucketCommand("bucket"),
        )
        assertEquals(
            listOf("aws", "s3", "mb", "s3://bucket", "--endpoint-url", "http://seaweedfs:8333"),
            s3MakeBucketCommand("bucket", "http://seaweedfs:8333"),
        )
    }

    @Test
    fun mcMakeBucketCommandIgnoresExisting() {
        assertEquals(
            listOf("mc", "mb", "--ignore-existing", "workbench/bucket"),
            mcMakeBucketCommand("workbench", "bucket"),
        )
        assertEquals(
            listOf("mc", "mb", "--ignore-existing", "workbench/bucket"),
            mcMakeBucketCommand("workbench", "bucket/"),
        )
    }

    @Test
    fun alreadyOwnsBucketRecognizesExistingBucket() {
        assertFalse(alreadyOwnsBucket(""))
        assertFalse(alreadyOwnsBucket("some other error"))
        assertTrue(alreadyOwnsBucket("An error occurred (BucketAlreadyOwnedByYou)"))
        assertTrue(alreadyOwnsBucket("An error occurred (BucketAlreadyExists)"))
    }

    @Test
    fun assetsFitBaseAcceptsTheAppBasePath() {
        val html = """<script src="/baseball/assets/index-a.js"></script>""" +
            """<link rel="stylesheet" href="/baseball/assets/index.css">"""
        assertTrue(assetsFitBase(html, "/baseball/"))
    }

    @Test
    fun assetsFitBaseAcceptsRelativeReferences() {
        val html = """<script src="./assets/index-a.js"></script>""" +
            """<link rel="stylesheet" href="./assets/index.css">"""
        assertTrue(assetsFitBase(html, "/fitness/"))
    }

    @Test
    fun assetsFitBaseRejectsTheOriginRoot() {
        val html = """<script src="/assets/index-a.js"></script>""" +
            """<link rel="stylesheet" href="/assets/index.css">"""
        assertFalse(assetsFitBase(html, "/baseball/"))
    }

    @Test
    fun assetsFitBaseIgnoresNonAssetAndAbsoluteReferences() {
        val html = """<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Outfit">""" +
            """<link rel="icon" href="/favicon.svg">""" +
            """<script src="https://cdn.example.com/assets/vendor.js"></script>"""
        assertTrue(assetsFitBase(html, "/baseball/"))
    }

    @Test
    fun storeUpstreamPointsAtTheSeaweedFsS3Port() {
        assertEquals("http://seaweedfs:8333", STORE_UPSTREAM)
    }

    @Test
    fun s3StepErrorNamesATimeoutInsteadOfAnEmptyFailure() {
        assertEquals(
            "S3 bucket create timed out after ${S3_COMMAND_TIMEOUT_SECONDS}s (object store unresponsive)",
            s3StepError("S3 bucket create", -1, ""),
        )
        assertEquals(
            "S3 publish failed: mc: access denied",
            s3StepError("S3 publish", 1, "mc: access denied\n"),
        )
    }
}
