package workbench

/*
 * The fleet overview and errors dashboards, ported from
 * tools/grafana_dashboards.py. Each function returns the panel list for one
 * board; grafana_panels.kt holds the panel shapes.
 */

internal fun handlerQuantile(q: String, alias: String): String {
    val base = "${GRAFANA_USER_API} AND msg:request | stats quantile($q, duration_ms)"
    return "$base as $alias"
}

internal fun overviewDashboard(): Map<String, Any?> {
    val panels = mutableListOf<Map<String, Any?>>()
    panels += row(1, "Fleet at a glance", 0)
    panels += stat(
        2,
        "Requests",
        "${GRAFANA_GATEWAY} | stats count() as c",
        grid(0, 1, 4, 4),
        desc = "Every request line the gateway has logged in this window.",
    )
    panels += stat(
        3,
        "Non-2xx/3xx",
        "${GRAFANA_GATEWAY} AND NOT status:200 AND NOT status:302 " +
            "AND NOT status:301 AND NOT status:304 | stats count() as c",
        grid(4, 1, 4, 4),
        desc = "4xx and 5xx. Zero is the healthy state.",
    )
    panels += stat(
        4,
        "5xx",
        "${GRAFANA_GATEWAY} AND status:500 AND NOT status:502 " +
            "AND NOT status:503 AND NOT status:504 | stats count() as c",
        grid(8, 1, 4, 4),
        desc = "Server faults from the apps behind the gateway, excluding the " +
            "502s the gateway itself raises when an upstream is down.",
    )
    panels += stat(
        5,
        "502 upstream down",
        "${GRAFANA_GATEWAY} AND status:502 | stats count() as c",
        grid(12, 1, 4, 4),
        desc = "The gateway could not reach a backing service. A burst here " +
            "with no matching 5xx below means a container is down or booting.",
    )
    panels += stat(
        6,
        "Containers seen",
        "${GRAFANA_ALL} | stats by (container) count() as c",
        grid(16, 1, 4, 4),
        desc = "Distinct containers that emitted at least one line.",
    )
    panels += stat(
        7,
        "Warnings",
        "${GRAFANA_ERRORS} | stats count() as c",
        grid(20, 1, 4, 4),
        desc = "warn, error and critical lines from every service.",
    )
    panels += row(8, "Traffic", 5)
    panels += timeseries(
        9,
        "Request rate by status",
        listOf(
            seriesTarget("${GRAFANA_GATEWAY} | stats by (_time:1m, status) count() as c", "A"),
        ),
        grid(0, 6, 16, 8),
        desc = "One series per HTTP status, per minute.",
    )
    panels += barchart(
        10,
        "Requests by path",
        "${GRAFANA_GATEWAY} | stats by (path) count() as c",
        grid(16, 6, 8, 8),
    )
    panels += row(11, "Where the time goes", 14)
    panels += timeseries(
        12,
        "Upstream response time p50 / p95 / p99",
        listOf(
            seriesTarget("${GRAFANA_GATEWAY} | stats quantile(0.50, request_time) as p50", "A", "p50"),
            seriesTarget("${GRAFANA_GATEWAY} | stats quantile(0.95, request_time) as p95", "B", "p95"),
            seriesTarget("${GRAFANA_GATEWAY} | stats quantile(0.99, request_time) as p99", "C", "p99"),
        ),
        grid(0, 15, 12, 8),
        unit = "s",
        desc = "nginx's own upstream timings. The p99 is the one that finds " +
            "a slow dependency; the p50 hides it.",
    )
    panels += timeseries(
        13,
        "API handler time p50 / p95 / p99",
        listOf(
            seriesTarget(handlerQuantile("0.50", "p50"), "A", "p50"),
            seriesTarget(handlerQuantile("0.95", "p95"), "B", "p95"),
            seriesTarget(handlerQuantile("0.99", "p99"), "C", "p99"),
        ),
        grid(12, 15, 12, 8),
        unit = "ms",
        desc = "duration_ms from the Kotlin services' own request line, which " +
            "excludes the gateway hop.",
    )
    panels += row(14, "Log volume", 23)
    panels += timeseries(
        15,
        "Lines per minute by container",
        listOf(
            seriesTarget("${GRAFANA_ALL} | stats by (_time:1m, container) count() as c", "A"),
        ),
        grid(0, 24, 24, 8),
        stack = true,
        desc = "A container that starts producing nothing has usually died; " +
            "one that starts producing a lot is usually looping.",
    )
    panels += table(
        16,
        "Lines by container",
        "${GRAFANA_ALL} | stats by (container) count() as c",
        grid(0, 32, 12, 9),
    )
    panels += table(
        17,
        "Top client agents",
        "${GRAFANA_GATEWAY} | stats by (ua) count() as c",
        grid(12, 32, 12, 9),
        desc = "Useful for telling a real user from a health probe.",
    )
    return dashboard(
        "fleet-overview",
        "Fleet Overview",
        listOf("logs", "overview"),
        panels,
        "Is the stack up, and is anything broken. Start here.",
    )
}

internal fun errorsDashboard(): Map<String, Any?> {
    val panels = mutableListOf<Map<String, Any?>>()
    panels += row(1, "Error budget", 0)
    panels += stat(
        2,
        "4xx",
        "${GRAFANA_GATEWAY} AND status:400 AND NOT status:401 " +
            "AND NOT status:403 AND NOT status:404 AND NOT status:405 " +
            "AND NOT status:409 AND NOT status:422 | stats count() as c",
        grid(0, 1, 6, 4),
    )
    panels += stat(
        3,
        "5xx",
        "${GRAFANA_GATEWAY} AND status:500 AND NOT status:502 " +
            "AND NOT status:503 | stats count() as c",
        grid(6, 1, 6, 4),
    )
    panels += stat(
        4,
        "502",
        "${GRAFANA_GATEWAY} AND status:502 | stats count() as c",
        grid(12, 1, 6, 4),
    )
    panels += stat(
        5,
        "499 client closed",
        "${GRAFANA_GATEWAY} AND status:499 | stats count() as c",
        grid(18, 1, 6, 4),
        desc = "The client hung up before the response. Usually a slow page " +
            "or a cancelled navigation, not a server fault.",
    )
    panels += row(6, "What is failing", 5)
    panels += timeseries(
        7,
        "Error rate by status class",
        listOf(
            seriesTarget(
                "${GRAFANA_GATEWAY} AND status:400 AND NOT status:401 " +
                    "AND NOT status:403 AND NOT status:404 " +
                    "AND NOT status:405 AND NOT status:409 " +
                    "AND NOT status:422 | stats by (_time:5m) count() as c",
                "A",
                "4xx",
            ),
            seriesTarget(
                "${GRAFANA_GATEWAY} AND status:500 AND NOT status:502 " +
                    "AND NOT status:503 | stats by (_time:5m) count() as c",
                "B",
                "5xx",
            ),
            seriesTarget(
                "${GRAFANA_GATEWAY} AND status:502 | stats by (_time:5m) count() as c",
                "C",
                "502",
            ),
        ),
        grid(0, 6, 12, 8),
    )
    panels += barchart(
        8,
        "Errors by path",
        "${GRAFANA_GATEWAY} AND (status:500 OR status:502 OR status:503) " +
            "| stats by (path) count() as c",
        grid(12, 6, 12, 8),
    )
    panels += row(9, "Application errors", 14)
    panels += table(
        10,
        "Non-2xx by path, all statuses",
        "${GRAFANA_GATEWAY} AND NOT status:200 AND NOT status:301 AND NOT status:302 " +
            "AND NOT status:304 | stats by (path, status) count() as c",
        grid(0, 15, 12, 9),
    )
    panels += logsPanel(
        11,
        "warn and error lines",
        GRAFANA_ERRORS,
        grid(12, 15, 12, 9),
        desc = "Every warn/error/critical line, newest first. This is " +
            "the panel to read when a number above moves.",
    )
    panels += row(12, "Recent failures", 24)
    panels += logsPanel(
        13,
        "Failed requests",
        "${GRAFANA_GATEWAY} AND status:500 OR (service:gateway AND status:502)",
        grid(0, 25, 24, 10),
        desc = "The raw lines behind the counts above, so a spike can " +
            "be traced to a request_id without leaving the dashboard.",
    )
    return dashboard(
        "errors",
        "Errors",
        listOf("logs", "errors"),
        panels,
        "What is broken, which path, and since when.",
    )
}
