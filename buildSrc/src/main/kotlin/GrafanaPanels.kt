package workbench

/*
 * Panel builders for the Grafana dashboards, ported from
 * tools/grafana_panels.py. Every query constant was run against the live
 * VictoriaLogs before being written down.
 */

internal const val GRAFANA_DS_UID: String = "victorialogs"
internal const val GRAFANA_ALL: String = "*"
internal const val GRAFANA_GATEWAY: String = "service:gateway"
internal const val GRAFANA_USER_API: String = "service:user-api"
internal const val GRAFANA_ERRORS: String = "level:error OR level:warn OR level:critical"

private fun logsDatasource(): Map<String, String> =
    linkedMapOf("type" to "victoriametrics-logs-datasource", "uid" to GRAFANA_DS_UID)

internal fun target(query: String, ref: String, legend: String = "{{status}}"): LinkedHashMap<String, Any?> {
    val value = LinkedHashMap<String, Any?>()
    value["refId"] = ref
    value["datasource"] = logsDatasource()
    value["queryType"] = "instant"
    value["expr"] = query
    value["legendFormat"] = legend
    return value
}

internal fun seriesTarget(query: String, ref: String, legend: String = "{{status}}"): LinkedHashMap<String, Any?> {
    val value = target(query, ref, legend)
    value["queryType"] = "range"
    return value
}

internal fun grid(x: Int, y: Int, w: Int, h: Int): Map<String, Int> =
    linkedMapOf("x" to x, "y" to y, "w" to w, "h" to h)

internal fun stat(
    panelId: Int,
    title: String,
    query: String,
    pos: Map<String, Int>,
    unit: String = "short",
    desc: String = "",
    legend: String = "value",
): Map<String, Any?> {
    val thresholds = linkedMapOf(
        "mode" to "absolute",
        "steps" to listOf(
            linkedMapOf<String, Any?>("color" to "green", "value" to null),
            linkedMapOf<String, Any?>("color" to "yellow", "value" to 1),
            linkedMapOf<String, Any?>("color" to "red", "value" to 10),
        ),
    )
    val defaults = linkedMapOf<String, Any?>(
        "unit" to unit,
        "color" to linkedMapOf("mode" to "thresholds"),
        "thresholds" to thresholds,
    )
    val options = linkedMapOf<String, Any?>(
        "reduceOptions" to linkedMapOf("calcs" to listOf("lastNotNull"), "fields" to "", "values" to false),
        "colorMode" to "value",
        "graphMode" to "none",
        "textMode" to "auto",
        "justifyMode" to "auto",
    )
    val fieldConfig = linkedMapOf<String, Any?>("defaults" to defaults, "overrides" to emptyList<Any>())
    val value = LinkedHashMap<String, Any?>()
    value["id"] = panelId
    value["type"] = "stat"
    value["title"] = title
    value["description"] = desc
    value["datasource"] = logsDatasource()
    value["gridPos"] = pos
    value["targets"] = listOf(target(query, "A", legend))
    value["options"] = options
    value["fieldConfig"] = fieldConfig
    return value
}

internal fun timeseries(
    panelId: Int,
    title: String,
    queries: List<Map<String, Any?>>,
    pos: Map<String, Int>,
    unit: String = "short",
    desc: String = "",
    stack: Boolean = false,
): Map<String, Any?> {
    val custom = linkedMapOf<String, Any?>(
        "drawStyle" to "line",
        "lineWidth" to 1,
        "fillOpacity" to if (stack) 8 else 0,
        "showPoints" to "never",
        "spanNulls" to true,
        "stacking" to linkedMapOf("mode" to if (stack) "normal" else "none", "group" to "A"),
    )
    val defaults = linkedMapOf<String, Any?>("unit" to unit, "custom" to custom)
    val legend = linkedMapOf<String, Any?>(
        "displayMode" to "table",
        "placement" to "bottom",
        "showLegend" to true,
        "calcs" to listOf("max", "mean", "sum"),
    )
    val targetList: List<Any?> = queries
    val value = LinkedHashMap<String, Any?>()
    value["id"] = panelId
    value["type"] = "timeseries"
    value["title"] = title
    value["description"] = desc
    value["datasource"] = logsDatasource()
    value["gridPos"] = pos
    value["targets"] = targetList
    value["options"] = linkedMapOf(
        "legend" to legend,
        "tooltip" to linkedMapOf("mode" to "multi", "sort" to "desc"),
    )
    value["fieldConfig"] = linkedMapOf("defaults" to defaults, "overrides" to emptyList<Any>())
    return value
}

internal fun barchart(
    panelId: Int,
    title: String,
    query: String,
    pos: Map<String, Int>,
    unit: String = "short",
    desc: String = "",
): Map<String, Any?> {
    val options = linkedMapOf<String, Any?>(
        "orientation" to "horizontal",
        "showValue" to "always",
        "legend" to linkedMapOf("displayMode" to "hidden", "showLegend" to false),
        "xTickLabelRotation" to 0,
    )
    val value = LinkedHashMap<String, Any?>()
    value["id"] = panelId
    value["type"] = "barchart"
    value["title"] = title
    value["description"] = desc
    value["datasource"] = logsDatasource()
    value["gridPos"] = pos
    value["targets"] = listOf(target(query, "A", "{{path}}"))
    value["options"] = options
    value["fieldConfig"] = linkedMapOf(
        "defaults" to linkedMapOf("unit" to unit),
        "overrides" to emptyList<Any>(),
    )
    return value
}

internal fun table(
    panelId: Int,
    title: String,
    query: String,
    pos: Map<String, Int>,
    desc: String = "",
): Map<String, Any?> {
    val organize = linkedMapOf<String, Any?>(
        "id" to "organize",
        "options" to linkedMapOf(
            "excludeByName" to linkedMapOf("Time" to true),
            "indexByName" to emptyMap<String, Any>(),
        ),
    )
    val options = linkedMapOf<String, Any?>(
        "showHeader" to true,
        "footer" to linkedMapOf("show" to false),
        "sortBy" to listOf(linkedMapOf("desc" to true, "displayName" to "Value")),
    )
    val value = LinkedHashMap<String, Any?>()
    value["id"] = panelId
    value["type"] = "table"
    value["title"] = title
    value["description"] = desc
    value["datasource"] = logsDatasource()
    value["gridPos"] = pos
    value["targets"] = listOf(target(query, "A"))
    value["transformations"] = listOf(organize)
    value["options"] = options
    value["fieldConfig"] = linkedMapOf(
        "defaults" to linkedMapOf("custom" to linkedMapOf("align" to "auto", "filterable" to true)),
        "overrides" to emptyList<Any>(),
    )
    return value
}

internal fun logsPanel(
    panelId: Int,
    title: String,
    query: String,
    pos: Map<String, Int>,
    desc: String = "",
): Map<String, Any?> {
    val options = linkedMapOf<String, Any?>(
        "showTime" to true,
        "wrapLogMessage" to true,
        "sortOrder" to "Descending",
        "enableLogDetails" to true,
    )
    val value = LinkedHashMap<String, Any?>()
    value["id"] = panelId
    value["type"] = "logs"
    value["title"] = title
    value["description"] = desc
    value["datasource"] = logsDatasource()
    value["gridPos"] = pos
    value["targets"] = listOf(target(query, "A"))
    value["options"] = options
    value["fieldConfig"] = linkedMapOf("defaults" to emptyMap<String, Any>(), "overrides" to emptyList<Any>())
    return value
}

internal fun row(panelId: Int, title: String, y: Int): Map<String, Any?> {
    val value = LinkedHashMap<String, Any?>()
    value["id"] = panelId
    value["type"] = "row"
    value["title"] = title
    value["collapsed"] = false
    value["gridPos"] = linkedMapOf("x" to 0, "y" to y, "w" to 24, "h" to 1)
    value["panels"] = emptyList<Any>()
    return value
}

internal fun dashboard(
    uid: String,
    title: String,
    tags: List<String>,
    panels: List<Map<String, Any?>>,
    description: String,
    seconds: String = "now-1h",
): Map<String, Any?> {
    val annotation = linkedMapOf<String, Any?>(
        "builtIn" to 1,
        "datasource" to linkedMapOf("type" to "grafana", "uid" to "-- Grafana --"),
        "enable" to true,
        "hide" to true,
        "iconColor" to "rgba(0, 211, 255, 1)",
        "name" to "Annotations & Alerts",
        "type" to "dashboard",
    )
    val template = linkedMapOf<String, Any?>(
        "name" to "ds",
        "label" to "Datasource",
        "type" to "datasource",
        "query" to "victoriametrics-logs-datasource",
        "current" to emptyMap<String, Any>(),
        "hide" to 2,
        "refresh" to 1,
    )
    val value = LinkedHashMap<String, Any?>()
    value["uid"] = uid
    value["title"] = title
    value["description"] = description
    value["tags"] = tags
    value["editable"] = true
    value["graphTooltip"] = 1
    value["schemaVersion"] = 41
    value["version"] = 1
    value["refresh"] = "30s"
    value["time"] = linkedMapOf("from" to seconds, "to" to "now")
    value["timepicker"] = linkedMapOf(
        "refresh_intervals" to listOf("10s", "30s", "1m", "5m", "15m", "1h"),
    )
    value["annotations"] = linkedMapOf("list" to listOf(annotation))
    value["templating"] = linkedMapOf("list" to listOf(template))
    value["panels"] = panels
    return value
}
