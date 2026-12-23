package workbench

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class GatewaySupportTest {
    /** The catalog shape apps.json carries for the six deployed APIs. */
    private fun catalogSpecs(): Map<String, ApiRouteSpec> = linkedMapOf(
        "times-up-api" to ApiRouteSpec("/times-up/api/", readTimeout = "120s"),
        "sloan-api" to ApiRouteSpec("/sloan/api/"),
        "calendar-sync-api" to ApiRouteSpec("/calendar-sync/api/"),
        "radio-api" to ApiRouteSpec("/radio-station/api/"),
        "fitness-api" to ApiRouteSpec("/fitness/api/"),
        "user-api" to ApiRouteSpec("/user-api/"),
    )

    @Test
    fun apiRoutesOfDerivesUpstreamNamesAndAddressesFromTheServiceKey() {
        val routes = apiRoutesOf(catalogSpecs()).associateBy { it.publicPath }
        val rss = requireNotNull(routes["/times-up/api/"])
        assertEquals("upstream_times_up_api", rss.upstreamVar)
        assertEquals("http://times-up-api:3000", rss.upstream)
        assertEquals("120s", rss.readTimeout)
        val user = requireNotNull(routes["/user-api/"])
        assertEquals("upstream_user_api", user.upstreamVar)
        assertEquals("http://user-api:3000", user.upstream)
        assertEquals(null, user.readTimeout)
    }

    @Test
    fun apiRoutesTokenRendersOneBlockPerRouteWithTheSharedShape() {
        val specs = catalogSpecs()
        val token = apiRoutesToken(specs)
        val blocks = token.split("\n\n")
        assertEquals(specs.size, blocks.size, "one block per route")
        for ((route, block) in apiRoutesOf(specs).zip(blocks)) {
            assertTrue("location ^~ ${route.publicPath} {" in block, block)
            assertTrue("set \$${route.upstreamVar} ${route.upstream};" in block, block)
            assertTrue("rewrite ^${route.publicPath}(.*)\$ /\$1 break;" in block, block)
            assertTrue("proxy_pass \$${route.upstreamVar};" in block, block)
            assertTrue("proxy_set_header X-Request-ID \$request_id;" in block, block)
            // The gateway is the trust boundary: it asserts the peer address and
            // drops the RFC-7239 alternative rather than passing client values on.
            assertTrue("proxy_set_header X-Forwarded-For \$remote_addr;" in block, block)
            assertTrue("proxy_set_header Forwarded \"\";" in block, block)
        }
    }

    @Test
    fun gatewayTemplateSanitizesForwardedHeaders() {
        var dir: java.io.File? = java.io.File(System.getProperty("user.dir")).absoluteFile
        while (dir != null && !java.io.File(dir, "apps.json").isFile) dir = dir.parentFile
        assertTrue(dir != null, "repo root not found from user.dir")
        val template = java.io.File(dir, "deploy/nginx/default.conf.template").readText()
        assertFalse(template.contains("\$proxy_add_x_forwarded_for"), "client chain would survive")
        val asserted = Regex("proxy_set_header X-Forwarded-For \\\$remote_addr;").findAll(template).count()
        val dropped = Regex("proxy_set_header Forwarded \"\";").findAll(template).count()
        assertTrue(asserted > 0, "no X-Forwarded-For assertion found")
        assertEquals(asserted, dropped, "every proxied location must drop Forwarded too")
    }

    @Test
    fun tlsHardeningPinsForwardSecrecyOnly() {
        val lines = tlsHardeningLines().joinToString("\n")
        assertTrue("ssl_protocols TLSv1.2 TLSv1.3;" in lines, lines)
        assertTrue("ssl_prefer_server_ciphers on;" in lines, lines)
        assertTrue("ECDHE-ECDSA-AES128-GCM-SHA256" in lines, lines)
        assertTrue("ECDHE-RSA-AES128-GCM-SHA256" in lines, lines)
        assertTrue("DES" !in lines && "RC4" !in lines && "3DES" !in lines, lines)
    }

    @Test
    fun tlsHardeningLeavesGroupNegotiationToOpenssl() {
        // An explicit ssl_ecdh_curve naming a group the linked OpenSSL does not
        // know rejects the whole list with emerg at startup, while OpenSSL 3.5+
        // already leads its default with the hybrid X25519MLKEM768 KEM.
        val lines = tlsHardeningLines().joinToString("\n")
        assertTrue("ssl_ecdh_curve" !in lines, lines)
    }

    @Test
    fun gatewayTemplateDeclaresEdgeFloodLimits() {
        var dir: java.io.File? = java.io.File(System.getProperty("user.dir")).absoluteFile
        while (dir != null && !java.io.File(dir, "apps.json").isFile) dir = dir.parentFile
        assertTrue(dir != null, "repo root not found from user.dir")
        val template = java.io.File(dir, "deploy/nginx/default.conf.template").readText()
        val required = listOf(
            "limit_req_zone \$binary_remote_addr zone=perip:10m rate=50r/s;",
            "limit_req_zone \$binary_remote_addr zone=auth:10m rate=5r/s;",
            "limit_conn_zone \$binary_remote_addr zone=connperip:10m;",
            "limit_conn connperip 30;",
            "limit_req zone=perip burst=100 nodelay;",
            "limit_req zone=auth burst=10 nodelay;",
        )
        for (directive in required) assertTrue(directive in template, "missing: \$directive")
    }

    private fun launcherCatalog(): AppCatalog {
        val dir = java.io.File.createTempFile("catalog", "").also {
            it.delete()
            it.mkdirs()
        }
        java.io.File(dir, "apps.json").writeText(
            """
            {
                "composeFile": "deploy/docker-compose.yml",
                "dockerOnly": {},
                "apiJars": { "user-api": "apps/user/api/build/libs/user-api-0.1.0.jar" },
                "apps": [
                    { "id": "baseball", "workspaces": ["baseball-tracker"], "services": ["baseball"],
                      "basePath": "/baseball/", "label": "Baseball" },
                    { "id": "user-web", "workspaces": ["user-web"], "services": ["user-web"],
                      "label": "Accounts", "gatewayPath": "/auth/" },
                    { "id": "user-api", "workspaces": ["user-api"], "services": ["user-api"] }
                ]
            }
            """.trimIndent(),
        )
        return loadAppCatalog(dir)
    }

    @Test
    fun gatewayAppsListLabelledAppsWithTheirGatewayPath() {
        val apps = gatewayAppsOf(launcherCatalog())
        assertEquals(
            listOf(
                GatewayApp("gateway", "Gateway", "/"),
                GatewayApp("baseball", "Baseball", "/baseball/"),
                GatewayApp("user-web", "Accounts", "/auth/"),
            ),
            apps,
        )
    }

    @Test
    fun gatewayAppsJsonRendersIdLabelPathPerEntry() {
        val json = gatewayAppsJson(listOf(GatewayApp("baseball", "Baseball", "/baseball/")))
        assertEquals("[\n  {\"id\": \"baseball\", \"label\": \"Baseball\", \"path\": \"/baseball/\"}\n]\n", json)
    }

    @Test
    fun apiRoutesTokenEmitsReadTimeoutOnlyWhereDeclared() {
        val blocks = apiRoutesToken(catalogSpecs()).split("\n\n")
        val rss = blocks.first { "times-up" in it }
        val sloan = blocks.first { "sloan" in it }
        assertTrue("proxy_read_timeout 120s;" in rss, rss)
        assertTrue("proxy_read_timeout" !in sloan, sloan)
    }
}

class AppCatalogApiRoutesTest {
    private fun catalogFile(apiRoutes: String): java.io.File {
        val dir = java.io.File.createTempFile("catalog", "").also {
            it.delete()
            it.mkdirs()
        }
        java.io.File(dir, "apps.json").writeText(
            """
            {
                "composeFile": "deploy/docker-compose.yml",
                "dockerOnly": {},
                "apiJars": { "times-up-api": "apps/times-up/api/build/libs/times-up-api-0.1.0.jar" },
                "apiRoutes": $apiRoutes,
                "apps": [
                    {
                        "id": "times-up",
                        "workspaces": ["times-up"],
                        "services": ["times-up"],
                        "basePath": "/times-up/"
                    }
                ]
            }
            """.trimIndent(),
        )
        return dir
    }

    @Test
    fun aRouteMustNameAServiceTheCatalogAlsoBuilds() {
        val error = assertFailsWith<IllegalStateException> {
            loadAppCatalog(catalogFile("""{ "ghost-api": { "path": "/ghost/api/" } }"""))
        }
        assertTrue("no such service in apiJars" in (error.message ?: ""), error.message)
    }

    @Test
    fun aRoutePathMustWrapTheSubpathInSlashes() {
        val error = assertFailsWith<IllegalStateException> {
            loadAppCatalog(catalogFile("""{ "times-up-api": { "path": "/times-up/api" } }"""))
        }
        assertTrue("must start and end" in (error.message ?: ""), error.message)
    }

    @Test
    fun aValidRouteSurvivesParsingWithItsTimeout() {
        val catalog =
            loadAppCatalog(catalogFile("""{ "times-up-api": { "path": "/times-up/api/", "readTimeout": "120s" } }"""))
        val spec = requireNotNull(catalog.apiRoutes["times-up-api"])
        assertEquals("/times-up/api/", spec.path)
        assertEquals("120s", spec.readTimeout)
    }
}
