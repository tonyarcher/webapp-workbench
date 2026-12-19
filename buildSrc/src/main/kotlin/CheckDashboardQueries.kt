package workbench

/*
 * Run every LogsQL query in the generated dashboards against the live
 * VictoriaLogs instance. Ported from tools/check_dashboard_queries.py: a
 * provisioned panel with an unparseable query renders empty instead of
 * failing loudly, so every committed expr is executed through a throwaway
 * curl container on the deploy_workbench network.
 */

internal const val DASHBOARD_QUERY_URL: String = "http://victoria-logs:9428/select/logsql/query"
private const val WSL_QUERY_TIMEOUT_SECONDS: Long = 180

internal data class DashboardQuery(val label: String, val expr: String)

internal fun walkPanelQueries(panels: List<*>): List<DashboardQuery> {
    val found = mutableListOf<DashboardQuery>()
    for (panelValue in panels) {
        val panel = panelValue as? Map<*, *> ?: continue
        val targets = panel["targets"] as? List<*> ?: continue
        for (targetValue in targets) {
            val target = targetValue as? Map<*, *> ?: continue
            val expr = target["expr"] as? String
            if (expr.isNullOrEmpty()) continue
            val title = panel["title"]?.toString() ?: "?"
            val ref = target["refId"]?.toString() ?: "None"
            found += DashboardQuery("$title [$ref]", expr)
        }
    }
    return found
}

internal fun shellQuote(value: String): String {
    if (value.isEmpty()) return "''"
    val safe = Regex("^[A-Za-z0-9_@%+=:,./-]+$")
    if (safe.matches(value)) return value
    return "'" + value.replace("'", "'\"'\"'") + "'"
}

internal fun dashboardQueryCommand(expr: String, dockerHost: String): String {
    val url = shellQuote(DASHBOARD_QUERY_URL)
    val query = shellQuote("query=$expr")
    return "export DOCKER_HOST=$dockerHost; " +
        "docker run --rm --network deploy_workbench curlimages/curl:latest " +
        "-sS --max-time 25 $url --data-urlencode $query " +
        "--data-urlencode 'start=now-24h' --data-urlencode 'end=now' " +
        "--data-urlencode 'limit=5'"
}

internal fun runDashboardQuery(
    expr: String,
    dockerHost: String,
    runner: (
        List<String>,
    ) -> ProcResult = { args -> runCapture(null, args, timeoutSeconds = WSL_QUERY_TIMEOUT_SECONDS) },
): Pair<Int, String> {
    val command = dashboardQueryCommand(expr, dockerHost)
    val result = runner(listOf("wsl", "-d", "Ubuntu", "-e", "bash", "-c", command))
    val out = result.stdout.trim()
    if ("cannot parse" in out || result.code != 0) {
        return 1 to out.take(200).ifEmpty { result.stderr.take(200) }
    }
    return 0 to out
}

internal fun runCheckDashboardQueries(
    root: java.io.File,
    env: Map<String, String> = System.getenv(),
    runner: (List<String>) -> ProcResult = { args ->
        runCapture(null, args, timeoutSeconds = WSL_QUERY_TIMEOUT_SECONDS)
    },
): Int {
    val dockerHost = env["DOCKER_HOST"].orEmpty()
    if (dockerHost.isEmpty()) {
        System.err.println("DOCKER_HOST is not set; point it at the deploy tunnel")
        return 1
    }
    val dir = grafanaDashboardsDir(root)
    val files = dir.listFiles { file -> file.isFile && file.name.endsWith(".json") }
        ?.sortedBy { it.name }
        .orEmpty()
    var total = 0
    var bad = 0
    for (path in files) {
        val board = parseJsonObject(path.readText()) ?: error("dashboard ${path.name} is not a JSON object")
        println("=== ${path.name}: ${board["title"]}")
        val queries = walkPanelQueries(board["panels"] as? List<*> ?: emptyList<Any>())
        if (queries.isEmpty()) println("  (no queries)")
        for (query in queries) {
            val (code, detail) = runDashboardQuery(query.expr, dockerHost, runner)
            total++
            if (code != 0) {
                bad++
                println("  PARSE FAIL  ${query.label}")
                println("              ${query.expr}")
                println("              $detail")
            } else {
                val rows = if (detail.isEmpty()) 0 else detail.count { it == '\n' } + 1
                println("  ok ($rows row(s))  ${query.label}")
            }
        }
        println()
    }
    println("${total - bad}/$total queries parse and execute")
    if (bad > 0) {
        println("RESULT: FAILED - a provisioned panel would render empty")
        return 1
    }
    println("RESULT: every dashboard query runs against the live instance")
    return 0
}
