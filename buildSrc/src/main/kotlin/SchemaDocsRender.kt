package workbench

/*
 * Schema-docs renderer, ported from deploy/schema-docs/render.py +
 * graphview.py: tbls JSON in, navigable static site out. Output stays
 * deliberately script-free (one inline stylesheet) so the gateway can serve
 * it under a strict CSP. Schemas are the parsed tbls JSON maps.
 */

val SCHEMA_STYLE: String = """
:root { color-scheme: dark; }
body { margin: 0; padding: 2rem 1rem;
  font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  background: #1b1e24; color: #e8eaed; }
main { max-width: 72rem; margin: 0 auto; }
a { color: #8ab4f8; }
nav.crumb { margin-bottom: 1rem; color: #9aa3b2; }
table { border-collapse: collapse; margin: 0.75rem 0 1.5rem; width: 100%; }
th, td { border: 1px solid #3a3f4a; padding: 0.35rem 0.6rem;
  text-align: left; vertical-align: top; }
th { background: #23272f; }
tbody tr:nth-child(even) { background: #20242c; }
code, pre { font-family: ui-monospace, Consolas, monospace; font-size: 0.9em; }
pre { background: #14161b; padding: 1rem; overflow-x: auto; border-radius: 8px; }
.badge { background: #2b303a; border-radius: 4px; padding: 0 0.3rem;
  font-size: 0.8em; font-weight: 600; }
img.diagram { max-width: 100%; background: #fff; border-radius: 8px; }
svg.relations { max-width: 100%; height: auto; }
.muted { color: #9aa3b2; }
#viewport { overflow: auto; max-height: 72vh; border: 1px solid #3a3f4a;
  border-radius: 8px; background: #14161b; cursor: grab; }
#viewport:active { cursor: grabbing; }
.graph-controls .logout { margin-bottom: 4px; }
""".trim()

private const val BOX_W = 230
private const val BOX_GAP = 90
private const val HEAD_H = 26
private const val LINE_H = 15
private const val BOX_PAD = 10

internal fun htmlEsc(value: String): String = value
    .replace("&", "&amp;")
    .replace("<", "&lt;")
    .replace(">", "&gt;")
    .replace("\"", "&quot;")
    .replace("'", "&#x27;")

internal fun schemaStr(map: Map<*, *>, key: String): String = map[key]?.toString() ?: ""

internal fun schemaList(map: Map<*, *>, key: String): List<Map<*, *>> =
    (map[key] as? List<*>)?.filterIsInstance<Map<*, *>>() ?: emptyList()

internal fun schemaQName(table: Map<*, *>): String =
    "${schemaStr(table, "schema")}.${schemaStr(table, "name")}".trim('.')

internal fun schemaTableFile(database: String, qualified: String): String = "$database--$qualified.html"

internal fun schemaPage(title: String, body: String): String {
    val lines = listOf(
        "<!doctype html>",
        "<html lang=\"en\">",
        "<head>",
        "<meta charset=\"UTF-8\">",
        "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1.0\">",
        "<title>${htmlEsc(title)}</title>",
        "<style>$SCHEMA_STYLE</style>",
        "</head>",
        "<body>",
        "<main>",
        body,
        "</main>",
        "</body>",
        "</html>",
        "",
    )
    return lines.joinToString("\n")
}

internal fun schemaKeyColumns(constraints: List<Map<*, *>>, kind: String): Set<String> {
    val names = mutableSetOf<String>()
    for (constraint in constraints) {
        if (schemaStr(constraint, "type").uppercase() == kind) {
            val cols = constraint["columns"] as? List<*> ?: continue
            cols.forEach { names.add(it.toString()) }
        }
    }
    return names
}

internal fun schemaColumnsTable(table: Map<*, *>): String {
    val constraints = schemaList(table, "constraints")
    val pkColumns = schemaKeyColumns(constraints, "PRIMARY KEY")
    val fkColumns = schemaKeyColumns(constraints, "FOREIGN KEY")
    val rows = mutableListOf<String>()
    for (column in schemaList(table, "columns")) {
        val name = schemaStr(column, "name")
        val badges = buildString {
            if (name in pkColumns) append(" <span class=\"badge\">PK</span>")
            if (name in fkColumns) append(" <span class=\"badge\">FK</span>")
        }
        val nullable = if (column["nullable"] == true) "yes" else "no"
        rows.add(
            "<tr>" +
                "<td><code>${htmlEsc(name)}</code>$badges</td>" +
                "<td><code>${htmlEsc(schemaStr(column, "type"))}</code></td>" +
                "<td>$nullable</td>" +
                "<td><code>${htmlEsc(column["default"]?.toString() ?: "")}</code></td>" +
                "<td>${htmlEsc(column["comment"]?.toString() ?: "")}</td>" +
                "</tr>",
        )
    }
    return "<table><thead><tr><th>Column</th><th>Type</th><th>Nullable</th>" +
        "<th>Default</th><th>Comment</th></tr></thead>" +
        "<tbody>${rows.joinToString("")}</tbody></table>"
}

internal fun schemaNamedList(items: List<Map<*, *>>, trailing: List<String>): String {
    if (items.isEmpty()) return ""
    val rows = items.map { item ->
        val detail = trailing.filter { !schemaStr(item, it).isEmpty() }
            .joinToString(" — ") { htmlEsc(schemaStr(item, it)) }
        "<li><code>${htmlEsc(schemaStr(item, "name"))}</code> $detail</li>"
    }
    return "<ul>${rows.joinToString("")}</ul>"
}

/** Index relations by child (their parents) and by parent (their children). */
internal fun schemaRelationMaps(schema: Map<*, *>): Pair<Map<String, List<Map<*, *>>>, Map<String, List<Map<*, *>>>> {
    val parents = mutableMapOf<String, MutableList<Map<*, *>>>()
    val children = mutableMapOf<String, MutableList<Map<*, *>>>()
    val qualifiedByBare = mutableMapOf<String, String>()
    for (table in schemaList(schema, "tables")) {
        qualifiedByBare.putIfAbsent(schemaStr(table, "name"), schemaQName(table))
    }
    fun normalize(name: String): String = qualifiedByBare[name] ?: name
    for (relation in schemaList(schema, "relations")) {
        val child = normalize(schemaStr(relation, "table"))
        val parent = normalize(schemaStr(relation, "parent_table"))
        val normalized = relation.toMutableMap()
        normalized["table"] = child
        normalized["parent_table"] = parent
        parents.getOrPut(child) { mutableListOf() }.add(normalized)
        children.getOrPut(parent) { mutableListOf() }.add(normalized)
    }
    return parents to children
}

internal fun schemaTablesByQName(schema: Map<*, *>): Map<String, Map<*, *>> =
    schemaList(schema, "tables").associateBy { schemaQName(it) }

internal fun schemaTableSection(table: Map<*, *>, database: String = ""): String {
    val qualified = schemaQName(table)
    val lines = mutableListOf<String>()
    lines.add("<h2 id=\"${htmlEsc(qualified)}\"><code>${htmlEsc(qualified)}</code></h2>")
    if (database.isNotEmpty()) {
        lines.add("<p><a href=\"${htmlEsc(schemaTableFile(database, qualified))}\">Relations picture</a></p>")
    }
    val comment = table["comment"]?.toString()
    if (!comment.isNullOrEmpty()) lines.add("<p>${htmlEsc(comment)}</p>")
    lines.add("<p class=\"muted\">${htmlEsc(schemaStr(table, "type"))}</p>")
    lines.add(schemaColumnsTable(table))
    val constraints = schemaNamedList(schemaList(table, "constraints"), listOf("type", "def"))
    if (constraints.isNotEmpty()) {
        lines.add("<h3>Constraints</h3>")
        lines.add(constraints)
    }
    val indexes = schemaNamedList(schemaList(table, "indexes"), listOf("def"))
    if (indexes.isNotEmpty()) {
        lines.add("<h3>Indexes</h3>")
        lines.add(indexes)
    }
    return lines.joinToString("\n")
}

internal fun schemaRelationsSection(relations: List<Map<*, *>>, database: String = ""): String {
    if (relations.isEmpty()) return ""
    val rows = relations.map { relation ->
        val child = schemaStr(relation, "table")
        val parent = schemaStr(relation, "parent_table")
        val childCols = (relation["columns"] as? List<*>)?.joinToString(",") { it.toString() } ?: ""
        val parentCols = (relation["parent_columns"] as? List<*>)?.joinToString(",") { it.toString() } ?: ""
        val childRef = if (database.isNotEmpty()) schemaTableFile(database, child) else "#$child"
        val parentRef = if (database.isNotEmpty()) schemaTableFile(database, parent) else "#$parent"
        "<li><a href=\"${htmlEsc(childRef)}\"><code>${htmlEsc(child)}</code></a>" +
            " (${htmlEsc(childCols)}) -&gt; " +
            "<a href=\"${htmlEsc(parentRef)}\"><code>${htmlEsc(parent)}</code></a>" +
            " (${htmlEsc(parentCols)})</li>"
    }
    return "<h2>Relations</h2><ul>" + rows.joinToString("") + "</ul>"
}

internal fun schemaDatabaseDiagram(name: String, diagram: Map<String, String>): String {
    if (!diagram["svg"].isNullOrEmpty()) {
        val src = htmlEsc("$name.svg")
        val img = "<img class=\"diagram\" src=\"$src\" alt=\"ER diagram for ${htmlEsc(name)}\">"
        return "<h2>ER diagram</h2>$img"
    }
    val mermaid = diagram["mermaid"] ?: ""
    if (mermaid.isNotEmpty()) return "<h2>ER diagram (Mermaid)</h2><pre>${htmlEsc(mermaid)}</pre>"
    return ""
}

internal fun schemaDatabasePage(name: String, schema: Map<*, *>, diagram: Map<String, String>): String {
    val tables = schemaList(schema, "tables")
    val lines = mutableListOf<String>()
    lines.add("<p><a href=\"index.html\">All databases</a></p>")
    lines.add("<h1>${htmlEsc(name)}</h1>")
    val desc = schema["desc"]?.toString()
    if (!desc.isNullOrEmpty()) lines.add("<p>${htmlEsc(desc)}</p>")
    lines.add(schemaDatabaseDiagram(name, diagram))
    lines.add("<p><a href=\"${htmlEsc(name)}--graph.html\">Open graph explorer</a></p>")
    val overviewRows = tables.map { table ->
        val qualified = schemaQName(table)
        "<tr><td><a href=\"${htmlEsc(schemaTableFile(name, qualified))}\">" +
            "<code>${htmlEsc(qualified)}</code></a></td>" +
            "<td>${schemaList(table, "columns").size}</td>" +
            "<td>${htmlEsc(table["comment"]?.toString() ?: "")}</td>" +
            "<td>${htmlEsc(schemaStr(table, "type"))}</td></tr>"
    }
    lines.add(
        "<table><thead><tr><th>Table</th><th>Columns</th><th>Comment</th><th>Type</th></tr></thead>" +
            "<tbody>${overviewRows.joinToString("")}</tbody></table>",
    )
    lines.add(schemaRelationsSection(schemaList(schema, "relations"), name))
    tables.forEach { lines.add(schemaTableSection(it, name)) }
    return schemaPage("Schema: $name", lines.joinToString("\n"))
}

internal fun schemaRelationLinks(relations: List<Map<*, *>>, database: String, outgoing: Boolean): String {
    if (relations.isEmpty()) return ""
    val rows = relations.map { relation ->
        val child = schemaStr(relation, "table")
        val parent = schemaStr(relation, "parent_table")
        val childCols = (relation["columns"] as? List<*>)?.joinToString(",") { it.toString() } ?: ""
        val parentCols = (relation["parent_columns"] as? List<*>)?.joinToString(",") { it.toString() } ?: ""
        "<li><a href=\"${htmlEsc(schemaTableFile(database, child))}\">" +
            "<code>${htmlEsc(child)}</code></a> (${htmlEsc(childCols)}) -&gt; " +
            "<a href=\"${htmlEsc(schemaTableFile(database, parent))}\">" +
            "<code>${htmlEsc(parent)}</code></a> (${htmlEsc(parentCols)})</li>"
    }
    val title = if (outgoing) "References (foreign keys out)" else "Referenced by"
    return "<h3>$title</h3><ul>${rows.joinToString("")}</ul>"
}

internal fun schemaTablePage(
    database: String,
    table: Map<*, *>,
    parents: List<Map<*, *>>,
    children: List<Map<*, *>>,
    byQName: Map<String, Map<*, *>>,
): String {
    val qualified = schemaQName(table)
    val lines = mutableListOf<String>()
    lines.add(
        "<nav class=\"crumb\"><a href=\"index.html\">All databases</a> / " +
            "<a href=\"${htmlEsc(database)}.html\">${htmlEsc(database)}</a> / " +
            "<code>${htmlEsc(qualified)}</code></nav>",
    )
    lines.add("<h1><code>${htmlEsc(qualified)}</code></h1>")
    val comment = table["comment"]?.toString()
    if (!comment.isNullOrEmpty()) lines.add("<p>${htmlEsc(comment)}</p>")
    lines.add("<p class=\"muted\">${htmlEsc(schemaStr(table, "type"))}</p>")
    if (parents.isNotEmpty() || children.isNotEmpty()) {
        lines.add("<h2>Relations picture</h2>")
        val explorer = "${htmlEsc(database)}--graph.html#${htmlEsc(qualified)}"
        lines.add("<p><a href=\"$explorer\">Open in graph explorer</a></p>")
        lines.add(schemaRelationsSvg(database, table, parents, children, byQName))
    }
    lines.add(schemaRelationLinks(parents, database, outgoing = true))
    lines.add(schemaRelationLinks(children, database, outgoing = false))
    lines.add("<h2>Columns</h2>")
    lines.add(schemaColumnsTable(table))
    val constraints = schemaNamedList(schemaList(table, "constraints"), listOf("type", "def"))
    if (constraints.isNotEmpty()) {
        lines.add("<h3>Constraints</h3>")
        lines.add(constraints)
    }
    val indexes = schemaNamedList(schemaList(table, "indexes"), listOf("def"))
    if (indexes.isNotEmpty()) {
        lines.add("<h3>Indexes</h3>")
        lines.add(indexes)
    }
    return schemaPage("$qualified · $database", lines.joinToString("\n"))
}

internal fun schemaIndexPage(names: List<String>, counts: Map<String, Int>, generatedAt: String): String {
    val rows = names.map { name ->
        "<tr><td><a href=\"${htmlEsc(name)}.html\">${htmlEsc(name)}</a></td>" +
            "<td>${counts[name] ?: 0}</td></tr>"
    }
    val body = listOf(
        "<h1>Database schemas</h1>",
        "<p class=\"muted\">Generated ${htmlEsc(generatedAt)} by tbls.</p>",
        "<table><thead><tr><th>Database</th><th>Tables</th></tr></thead>" +
            "<tbody>${rows.joinToString("")}</tbody></table>",
    ).joinToString("\n")
    return schemaPage("Database schemas", body)
}

/** Render the whole site: index, one page per database, one page per table. */
internal fun schemaRenderSite(
    schemas: Map<String, Map<*, *>>,
    generatedAt: String,
    diagrams: Map<String, Map<String, String>> = emptyMap(),
    graphScriptSrc: String = "explorer/schema-explorer.js",
): Map<String, String> {
    val pages = LinkedHashMap<String, String>()
    val counts = mutableMapOf<String, Int>()
    for ((name, schema) in schemas) {
        counts[name] = schemaList(schema, "tables").size
        pages["$name.html"] = schemaDatabasePage(name, schema, diagrams[name] ?: emptyMap())
        pages["$name--graph.html"] = schemaGraphPage(name, schema, graphScriptSrc)
        val (parents, children) = schemaRelationMaps(schema)
        val byQName = schemaTablesByQName(schema)
        for (table in schemaList(schema, "tables")) {
            val qualified = schemaQName(table)
            pages[schemaTableFile(name, qualified)] = schemaTablePage(
                name,
                table,
                parents[qualified] ?: emptyList(),
                children[qualified] ?: emptyList(),
                byQName,
            )
        }
    }
    pages["index.html"] = schemaIndexPage(schemas.keys.sorted(), counts, generatedAt)
    return pages
}

// --- relations picture (SVG boxes and edges) --------------------------------

internal fun schemaBoxHeight(table: Map<*, *>): Int = HEAD_H + BOX_PAD + LINE_H * schemaList(table, "columns").size

private fun schemaBoxSvg(x: Int, y: Int, table: Map<*, *>, href: String?, accent: String): List<String> {
    val height = schemaBoxHeight(table)
    val qualified = schemaQName(table)
    val constraints = schemaList(table, "constraints")
    val pkColumns = schemaKeyColumns(constraints, "PRIMARY KEY")
    val fkColumns = schemaKeyColumns(constraints, "FOREIGN KEY")
    val parts = mutableListOf<String>()
    if (href != null) parts.add("<a href=\"${htmlEsc(href)}\">")
    parts.add(
        "<rect x=\"$x\" y=\"$y\" width=\"$BOX_W\" height=\"$height\" rx=\"6\" " +
            "fill=\"#23272f\" stroke=\"$accent\" stroke-width=\"2\"/>",
    )
    parts.add(
        "<text x=\"${x + BOX_PAD}\" y=\"${y + 18}\" fill=\"#e8eaed\" font-size=\"13\" " +
            "font-weight=\"bold\">${htmlEsc(qualified)}</text>",
    )
    for ((index, column) in schemaList(table, "columns").withIndex()) {
        val colName = schemaStr(column, "name")
        val marks = (if (colName in pkColumns) " PK" else "") + (if (colName in fkColumns) " FK" else "")
        val cy = y + HEAD_H + BOX_PAD + (index + 1) * LINE_H - 4
        parts.add(
            "<text x=\"${x + BOX_PAD}\" y=\"$cy\" fill=\"#c9d1d9\" font-size=\"11\">" +
                "${htmlEsc(colName)}: ${htmlEsc(schemaStr(column, "type"))}${htmlEsc(marks)}</text>",
        )
    }
    if (href != null) parts.add("</a>")
    return parts
}

private fun schemaStackBoxes(
    parts: MutableList<String>,
    tables: List<Map<*, *>>,
    x: Int,
    totalH: Int,
    database: String,
): Map<String, Int> {
    val heights = tables.map { schemaBoxHeight(it) }
    val gap = 16
    val used = heights.sum() + gap * maxOf(0, tables.size - 1)
    var y = BOX_PAD + maxOf(0, (totalH - BOX_PAD * 2 - used) / 2)
    val positions = mutableMapOf<String, Int>()
    for ((table, height) in tables.zip(heights)) {
        val qualified = schemaQName(table)
        positions[qualified] = y
        parts.addAll(schemaBoxSvg(x, y, table, schemaTableFile(database, qualified), "#58a6ff"))
        y += height + gap
    }
    return positions
}

private fun schemaEdgesSvg(
    relations: List<Map<*, *>>,
    sideX: Int,
    focusY: Int,
    focusH: Int,
    sideYs: Map<String, Int>,
    byQName: Map<String, Map<*, *>>,
    isParent: Boolean,
): List<String> {
    val parts = mutableListOf<String>()
    val centerX = BOX_W + BOX_GAP
    val focusCy = focusY + focusH / 2
    for (relation in relations) {
        val other = schemaStr(relation, if (isParent) "parent_table" else "table")
        if (other !in sideYs || other !in byQName) continue
        val sideCy = sideYs.getValue(other) + schemaBoxHeight(byQName.getValue(other)) / 2
        val (x1, x2) = if (isParent) BOX_W to centerX else (centerX + BOX_W) to sideX
        val mid = (x1 + x2) / 2
        val label = (relation["columns"] as? List<*>)?.joinToString(", ") { it.toString() } ?: ""
        val parentLabel = (relation["parent_columns"] as? List<*>)?.joinToString(", ") { it.toString() } ?: ""
        parts.add(
            "<path d=\"M$x1,$sideCy H$mid V$focusCy H$x2\" fill=\"none\" " +
                "stroke=\"#8ab4f8\" stroke-width=\"1.5\"/>",
        )
        parts.add(
            "<text x=\"$mid\" y=\"${minOf(sideCy, focusCy) - 3}\" fill=\"#9aa3b2\" " +
                "font-size=\"10\" text-anchor=\"middle\">" +
                "${htmlEsc(label)} → ${htmlEsc(parentLabel)}</text>",
        )
    }
    return parts
}

internal fun schemaRelationsSvg(
    database: String,
    focus: Map<*, *>,
    parents: List<Map<*, *>>,
    children: List<Map<*, *>>,
    byQName: Map<String, Map<*, *>>,
): String {
    val parentTables = parents.mapNotNull { byQName[schemaStr(it, "parent_table")] }
    val childTables = children.mapNotNull { byQName[schemaStr(it, "table")] }
    val centerX = BOX_W + BOX_GAP
    val rightX = centerX + BOX_W + BOX_GAP
    val totalW = rightX + BOX_W + BOX_PAD
    val focusH = schemaBoxHeight(focus)
    val rowsH = maxOf(focusH, (parentTables + childTables).maxOfOrNull { schemaBoxHeight(it) } ?: focusH)
    val totalH = rowsH + BOX_PAD * 2
    val focusY = BOX_PAD + (rowsH - focusH) / 2
    val parts = mutableListOf<String>()
    parts.add(
        "<svg class=\"relations\" viewBox=\"0 0 $totalW $totalH\" role=\"img\" " +
            "aria-label=\"Relations of ${htmlEsc(schemaQName(focus))}\" xmlns=\"http://www.w3.org/2000/svg\">",
    )
    val parentYs = schemaStackBoxes(parts, parentTables, 0, totalH, database)
    val childYs = schemaStackBoxes(parts, childTables, rightX, totalH, database)
    parts.addAll(schemaBoxSvg(centerX, focusY, focus, null, "#f0883e"))
    parts.addAll(schemaEdgesSvg(parents, 0, focusY, focusH, parentYs, byQName, isParent = true))
    parts.addAll(schemaEdgesSvg(children, rightX, focusY, focusH, childYs, byQName, isParent = false))
    parts.add("</svg>")
    return parts.joinToString("")
}

/** The explorer's JSON: tables with columns, and FK edges between them. */
internal fun schemaGraphData(schema: Map<*, *>): Map<String, Any?> {
    val tables = LinkedHashMap<String, Any?>()
    for (table in schemaList(schema, "tables")) {
        val constraints = schemaList(table, "constraints")
        val pkColumns = schemaKeyColumns(constraints, "PRIMARY KEY")
        val fkColumns = schemaKeyColumns(constraints, "FOREIGN KEY")
        tables[schemaQName(table)] = mapOf(
            "columns" to schemaList(table, "columns").map { column ->
                val colName = schemaStr(column, "name")
                mapOf<String, Any?>(
                    "name" to colName,
                    "type" to schemaStr(column, "type"),
                    "pk" to (colName in pkColumns),
                    "fk" to (colName in fkColumns),
                )
            },
        )
    }
    val edges = schemaList(schema, "relations").map { relation ->
        mapOf<String, Any?>(
            "child" to schemaStr(relation, "table"),
            "columns" to ((relation["columns"] as? List<*>)?.map { it.toString() } ?: emptyList<String>()),
            "parent" to schemaStr(relation, "parent_table"),
            "parentColumns" to ((relation["parent_columns"] as? List<*>)?.map { it.toString() } ?: emptyList<String>()),
        )
    }
    val first = tables.keys.firstOrNull() ?: ""
    val result = LinkedHashMap<String, Any?>()
    result["tables"] = tables
    result["edges"] = edges
    result["first"] = first
    return result
}

/** Render the interactive explorer shell; the Compose explorer bundle draws the graph. */
internal fun schemaGraphPage(
    database: String,
    schema: Map<*, *>,
    scriptSrc: String = "explorer/schema-explorer.js",
): String {
    val payload = groovy.json.JsonOutput.toJson(schemaGraphData(schema)).replace("<", "\\u003c")
    val body = listOf(
        "<nav class=\"crumb\"><a href=\"index.html\">All databases</a> / " +
            "<a href=\"${htmlEsc(database)}.html\">${htmlEsc(database)}</a> / graph</nav>",
        "<h1>${htmlEsc(database)} relations graph</h1>",
        "<div id=\"root\"></div>",
        "<script type=\"application/json\" id=\"graph-data\">$payload</script>",
        "<script src=\"${htmlEsc(scriptSrc)}\"></script>",
    ).joinToString("\n")
    return schemaPage("$database graph · Schema docs", body)
}
