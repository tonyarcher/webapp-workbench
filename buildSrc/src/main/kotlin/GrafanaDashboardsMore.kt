package workbench

/*
 * The auth/OAuth and services dashboards, ported from
 * tools/grafana_dashboards.py.
 */

internal fun authDashboard(): Map<String, Any?> {
    val panels = mutableListOf<Map<String, Any?>>()
    panels += row(1, "Sign-in activity", 0)
    panels += stat(
        2,
        "Authorize calls",
        "${GRAFANA_USER_API} AND path:/oauth/authorize | stats count() as c",
        grid(0, 1, 6, 4),
    )
    panels += stat(
        3,
        "Token calls",
        "${GRAFANA_USER_API} AND path:/oauth/token | stats count() as c",
        grid(6, 1, 6, 4),
    )
    panels += stat(
        4,
        "Token rejections",
        "${GRAFANA_USER_API} AND msg:token_rejected | stats count() as c",
        grid(12, 1, 6, 4),
        desc = "invalid_grant. Any non-zero value here is worth reading: the " +
            "log records which fields arrived and whether a PKCE verifier " +
            "was present, never its value.",
    )
    panels += stat(
        5,
        "Sessions opened",
        "${GRAFANA_USER_API} AND path:/oauth/token AND status:200 | stats count() as c",
        grid(18, 1, 6, 4),
    )
    panels += row(6, "Flow", 5)
    val oauthCalls = listOf(
        seriesTarget(
            "${GRAFANA_USER_API} AND path:/oauth/authorize | stats by (_time:1m) count() as c",
            "A",
            "authorize",
        ),
        seriesTarget(
            "${GRAFANA_USER_API} AND path:/oauth/token | stats by (_time:1m) count() as c",
            "B",
            "token",
        ),
    )
    panels += timeseries(7, "OAuth calls per minute", oauthCalls, grid(0, 6, 12, 8))
    panels += timeseries(
        8,
        "Token outcome",
        listOf(
            seriesTarget(
                "${GRAFANA_USER_API} AND path:/oauth/token | stats by (_time:1m, status) count() as c",
                "A",
            ),
        ),
        grid(12, 6, 12, 8),
        desc = "A 400 here paired with a token_rejected is a rejected grant, " +
            "not a broken endpoint.",
    )
    panels += row(9, "Rate limiting", 14)
    panels += timeseries(
        10,
        "oauth endpoint calls per minute",
        oauthCalls,
        grid(0, 15, 12, 8),
        desc = "The token endpoint is rate limited in Postgres. A flat ceiling " +
            "here with 429s in the raw log means the limiter is working.",
    )
    panels += row(11, "Detail", 23)
    panels += logsPanel(
        12,
        "Token rejections",
        "${GRAFANA_USER_API} AND msg:token_rejected",
        grid(0, 24, 24, 9),
        desc = "fields lists which form keys arrived, verifier_present " +
            "says whether a PKCE verifier came at all, and " +
            "verifier_len its length. The verifier itself is never " +
            "logged.",
    )
    panels += table(
        13,
        "Calls by path and status",
        "${GRAFANA_USER_API} AND path:/oauth/* | stats by (path, status) count() as c",
        grid(0, 33, 12, 9),
    )
    panels += table(
        14,
        "Readiness",
        "${GRAFANA_USER_API} AND msg:ready | stats by (service) count() as c",
        grid(12, 33, 12, 9),
        desc = "One per boot. A gap here is a restart.",
    )
    return dashboard(
        "auth",
        "Auth and OAuth",
        listOf("logs", "auth"),
        panels,
        "The OAuth sign-in flow, which is the most failure-prone part of this " +
            "stack and the hardest to debug from a terminal.",
    )
}

internal fun servicesDashboard(): Map<String, Any?> {
    val panels = mutableListOf<Map<String, Any?>>()
    panels += row(1, "Throughput", 0)
    panels += timeseries(
        2,
        "Log lines per minute, all containers",
        listOf(
            seriesTarget("${GRAFANA_ALL} | stats by (_time:1m, container) count() as c", "A"),
        ),
        grid(0, 1, 24, 9),
        stack = true,
    )
    panels += row(3, "Who is talking", 10)
    panels += barchart(
        4,
        "Lines by container",
        "${GRAFANA_ALL} | stats by (container) count() as c",
        grid(0, 11, 12, 10),
    )
    panels += barchart(
        5,
        "Request sources",
        "${GRAFANA_GATEWAY} | stats by (remote_addr) count() as c",
        grid(12, 11, 12, 10),
        desc = "remote_addr as the gateway saw it.",
    )
    panels += row(6, "The JVMs", 21)
    panels += table(
        7,
        "API requests by service and path",
        "${GRAFANA_USER_API} AND msg:request | stats by (service, path) count() as c",
        grid(0, 22, 12, 9),
    )
    panels += timeseries(
        8,
        "API handler time p95 by service",
        listOf(
            seriesTarget(
                "msg:request AND duration_ms:* | stats quantile(0.95, duration_ms) as p95",
                "A",
            ),
        ),
        grid(12, 22, 12, 9),
        unit = "ms",
        desc = "Across every Kotlin service that logs duration_ms. Boot is " +
            "about 31s, so a service well above that on a health check is " +
            "worth a look.",
    )
    panels += row(9, "Raw", 31)
    panels += logsPanel(
        10,
        "Everything, newest first",
        GRAFANA_ALL,
        grid(0, 32, 24, 12),
        desc = "The firehose. Filter with the container field or a " +
            "LogsQL term like service:gateway.",
    )
    return dashboard(
        "services",
        "Services",
        listOf("logs", "services"),
        panels,
        "Per-container behaviour across the whole stack.",
    )
}
