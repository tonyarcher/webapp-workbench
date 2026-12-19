package workbench

import java.io.File
import java.nio.file.Files
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class GrafanaDashboardsTest {
    private val root: File = findRepoRoot()

    @Test
    fun generatedDashboardsMatchCommittedJson() {
        assertEquals(0, checkGrafanaDashboards(root), "committed dashboards drifted from the generator")
    }

    @Test
    fun providerYamlMatchesCommittedCopy() {
        val committed = File(grafanaDashboardsDir(root), "dashboards.yaml").readText()
        assertEquals(committed, GRAFANA_PROVIDER_YAML)
        assertTrue(committed.startsWith("\n# Grafana loads"))
    }

    @Test
    fun dashboardUidsHaveExpectedOrder() {
        val uids = GRAFANA_DASHBOARDS.map { (_, build) -> build()["uid"] }
        assertEquals(listOf("fleet-overview", "errors", "auth", "services"), uids)
    }

    @Test
    fun checkModeDetectsDriftAndMissingFiles() {
        val temp = Files.createTempDirectory("grafana-test-").toFile().apply { deleteOnExit() }
        val dir = File(temp, GRAFANA_DASHBOARDS_DIR)
        writeGrafanaDashboards(temp, dir)
        assertEquals(0, checkGrafanaDashboards(temp, dir))
        val errors = File(dir, "errors.json")
        errors.writeText(errors.readText().replace("What is broken", "Changed"))
        assertEquals(1, checkGrafanaDashboards(temp, dir))
        errors.delete()
        assertEquals(1, checkGrafanaDashboards(temp, dir))
    }

    @Test
    fun seriesTargetIsRangeWhileTargetIsInstant() {
        assertEquals("instant", target("q", "A")["queryType"])
        assertEquals("range", seriesTarget("q", "A")["queryType"])
        assertEquals(
            "{{path}}",
            barchart(1, "B", "q", grid(0, 0, 1, 1))["targets"].let { targets ->
                ((targets as List<*>).single() as Map<*, *>)["legendFormat"]
            },
        )
    }

    @Test
    fun handlerQuantileKeepsDistinctAliases() {
        assertEquals(
            "service:user-api AND msg:request | stats quantile(0.95, duration_ms) as p95",
            handlerQuantile("0.95", "p95"),
        )
    }
}
