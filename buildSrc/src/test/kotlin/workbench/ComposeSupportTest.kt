package workbench

import kotlin.test.Test
import kotlin.test.assertEquals

class ComposeSupportTest {
    @Test
    fun selectedServicesBuildOnlyTheirOwnImagesThenUpNoBuild() {
        // A selected deploy must not build dependency images (the gateway
        // depends_on every API, so up --build gateway needs every jar).
        // Phase 1 builds only the named services; phase 2 starts them and
        // their already-built dependencies without rebuilding.
        val phases = composePhases(
            services = listOf("gateway", "times-up-api"),
            extras = emptyList(),
            action = "up",
            noBuild = false,
        )
        assertEquals(
            listOf(
                listOf("build", "gateway", "times-up-api"),
                listOf("up", "-d", "--no-build", "--remove-orphans", "gateway", "times-up-api"),
            ),
            phases,
        )
    }

    @Test
    fun unselectedDeployStaysSinglePhaseUpWithBuild() {
        val phases = composePhases(
            services = emptyList(),
            extras = emptyList(),
            action = "up",
            noBuild = false,
        )
        assertEquals(listOf(listOf("up", "-d", "--build", "--remove-orphans")), phases)
    }

    @Test
    fun staleGatewayIsAppendedToSelectedServices() {
        // The gateway image bakes the rendered config and certs. An app-scoped
        // deploy that never names it leaves a stale config serving in prod.
        assertEquals(
            listOf("times-up-api", "gateway"),
            servicesWithStaleGateway(listOf("times-up-api"), gatewayStale = true),
        )
        assertEquals(
            emptyList(),
            servicesWithStaleGateway(emptyList(), gatewayStale = true),
        )
    }

    @Test
    fun freshGatewayLeavesSelectedServicesUntouched() {
        assertEquals(
            listOf("gateway"),
            servicesWithStaleGateway(listOf("gateway"), gatewayStale = true),
        )
        assertEquals(
            listOf("times-up-api"),
            servicesWithStaleGateway(listOf("times-up-api"), gatewayStale = false),
        )
        assertEquals(
            emptyList(),
            servicesWithStaleGateway(emptyList(), gatewayStale = false),
        )
    }

    @Test
    fun noBuildFlagStaysSinglePhaseWithoutBuildFlag() {
        val phases = composePhases(
            services = listOf("gateway"),
            extras = listOf("-q"),
            action = "up",
            noBuild = true,
        )
        assertEquals(
            listOf(listOf("up", "-d", "--remove-orphans", "gateway", "-q")),
            phases,
        )
    }

    @Test
    fun buildFlavoredPassthroughMovesToBuildPhase() {
        // --no-cache is a build flag: on up --no-build compose rejects it.
        val phases = composePhases(
            services = listOf("gateway"),
            extras = listOf("--no-cache", "-q"),
            action = "up",
            noBuild = false,
        )
        assertEquals(
            listOf(
                listOf("build", "gateway", "--no-cache"),
                listOf("up", "-d", "--no-build", "--remove-orphans", "gateway", "-q"),
            ),
            phases,
        )
    }

    @Test
    fun dependencyClosureFollowsDependsOnTransitively() {
        val text = """
            services:
                gateway:
                    depends_on:
                        - times-up-api
                        - user-api
                times-up-api:
                    depends_on:
                        - postgres
                user-api:
                postgres:
        """.trimIndent()
        assertEquals(
            setOf("times-up-api", "user-api", "postgres"),
            dependencyClosure(text, listOf("gateway")),
        )
        assertEquals(emptySet(), dependencyClosure(text, listOf("user-api")))
    }

    @Test
    fun buildableServicesExcludeImageOnlyServices() {
        // forgejo is pulled, not built: the missing-image expansion must
        // never try to build it.
        val text = """
            services:
                gateway:
                    build:
                        context: .
                forgejo:
                    image: codeberg.org/forgejo/forgejo:17.0.5
                times-up-api:
                    build:
                        context: .
        """.trimIndent()
        assertEquals(setOf("gateway", "times-up-api"), composeBuildableServices(text))
    }

    @Test
    fun buildOnlyAndDownStaySinglePhase() {
        assertEquals(
            listOf(listOf("build", "gateway")),
            composePhases(listOf("gateway"), emptyList(), "build-only", noBuild = false),
        )
        assertEquals(
            listOf(listOf("down")),
            composePhases(emptyList(), emptyList(), "down", noBuild = false),
        )
        assertEquals(
            listOf(listOf("ps", "gateway")),
            composePhases(listOf("gateway"), emptyList(), "status", noBuild = false),
        )
    }
}
