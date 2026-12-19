package workbench

import java.io.File
import java.nio.file.Files
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class CheckDashboardQueriesTest {
    @Test
    fun walksOnlyTargetsWithExpr() {
        val panels = listOf(
            mapOf(
                "title" to "One",
                "targets" to listOf(
                    mapOf("refId" to "A", "expr" to "q"),
                    mapOf("refId" to "B", "expr" to ""),
                ),
            ),
            "bad",
            mapOf("title" to "NoTargets"),
        )
        assertEquals(listOf(DashboardQuery("One [A]", "q")), walkPanelQueries(panels))
    }

    @Test
    fun commandQuotesQueryAndPinsDockerHost() {
        val command = dashboardQueryCommand("foo AND msg:bar", "tcp://127.0.0.1:2375")
        assertTrue(
            command.startsWith("export DOCKER_HOST=tcp://127.0.0.1:2375; docker run --rm --network deploy_workbench"),
        )
        assertTrue("--data-urlencode 'query=foo AND msg:bar'" in command)
        assertTrue("http://victoria-logs:9428/select/logsql/query" in command)
    }

    @Test
    fun parseFailureAndNonZeroExitAreReported() {
        val (parseCode, parseDetail) = runDashboardQuery("q", "host") { ProcResult(0, "cannot parse query", "") }
        assertEquals(1, parseCode)
        assertEquals("cannot parse query", parseDetail)
        val (exitCode, exitDetail) = runDashboardQuery("q", "host") { ProcResult(3, "", "stderr detail") }
        assertEquals(1, exitCode)
        assertEquals("stderr detail", exitDetail)
        val (okCode, okDetail) = runDashboardQuery("q", "host") { ProcResult(0, " row\n", "") }
        assertEquals(0, okCode)
        assertEquals("row", okDetail)
    }

    @Test
    fun missingDockerHostFails() {
        assertEquals(1, runCheckDashboardQueries(File("."), emptyMap()) { ProcResult(0, "", "") })
    }

    @Test
    fun runsEveryQueryAndReportsParseFailure() {
        val root = Files.createTempDirectory("dash-queries-").toFile().apply { deleteOnExit() }
        val dir = File(root, GRAFANA_DASHBOARDS_DIR).apply { mkdirs() }
        File(dir, "a.json").writeText(
            "{\"title\":\"Board\",\"panels\":[{\"title\":\"P\",\"targets\":[{\"refId\":\"A\",\"expr\":\"q1\"}]}]}",
        )
        val seen = mutableListOf<String>()
        val ok = runCheckDashboardQueries(root, mapOf("DOCKER_HOST" to "tunnel")) { args ->
            seen += args.last()
            ProcResult(0, "row\n", "")
        }
        assertEquals(0, ok)
        assertEquals(1, seen.size)
        assertTrue("query=q1" in seen.single())
        val fail = runCheckDashboardQueries(root, mapOf("DOCKER_HOST" to "tunnel")) {
            ProcResult(0, "cannot parse", "")
        }
        assertEquals(1, fail)
    }
}
