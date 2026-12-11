# Static schema-docs renderer: tbls JSON in, navigable static site out.
#
# Pure and stdlib-only so the runner image stays small and the rendering is
# unit-testable without a database (see tools/schema_docs_test.py). The output
# is deliberately script-free: no JavaScript, one inline stylesheet, so the
# gateway can serve it under a strict Content-Security-Policy.
#
# Site shape (flat files under the prefix):
#   index.html                          all databases
#   <db>.html                           tables, full diagram, relations
#   <db>--<schema>.<table>.html         one table + its relations picture
#
# Run by deploy/schema-docs/run.py inside the schema-docs image. Not run by hand.

from __future__ import annotations

import html
import json
from typing import Any

STYLE = """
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
""".strip()

BOX_W = 230
BOX_GAP = 90
HEAD_H = 26
LINE_H = 15
PAD = 10


def esc(value: object) -> str:
    """Escape one interpolated value for HTML text or attribute context."""
    return html.escape(str(value), quote=True)


def qname(table: dict[str, Any]) -> str:
    """The qualified display name of one table (schema.name)."""
    return f"{table.get('schema', '')}.{table.get('name', '')}".strip(".")


def table_file(database: str, qualified: str) -> str:
    """The per-table page file name for one table of one database."""
    return f"{database}--{qualified}.html"


def page(title: str, body: str) -> str:
    """Wrap one body fragment in the shared page shell."""
    lines = [
        "<!doctype html>",
        '<html lang="en">',
        "<head>",
        '<meta charset="UTF-8">',
        '<meta name="viewport" content="width=device-width, initial-scale=1.0">',
        f"<title>{esc(title)}</title>",
        f"<style>{STYLE}</style>",
        "</head>",
        "<body>",
        "<main>",
        body,
        "</main>",
        "</body>",
        "</html>",
        "",
    ]
    return "\n".join(lines)


def key_columns(constraints: list[dict[str, Any]], kind: str) -> set[str]:
    """Column names covered by constraints of one type (PRIMARY KEY, FOREIGN KEY)."""
    names: set[str] = set()
    for constraint in constraints:
        if str(constraint.get("type", "")).upper() == kind:
            names.update(str(c) for c in constraint.get("columns") or [])
    return names


def columns_table(table: dict[str, Any]) -> str:
    """Render one table's column list, badging PK and FK columns."""
    constraints = table.get("constraints") or []
    pk_columns = key_columns(constraints, "PRIMARY KEY")
    fk_columns = key_columns(constraints, "FOREIGN KEY")
    rows: list[str] = []
    for column in table.get("columns") or []:
        name = str(column.get("name", ""))
        badges = ""
        if name in pk_columns:
            badges += ' <span class="badge">PK</span>'
        if name in fk_columns:
            badges += ' <span class="badge">FK</span>'
        nullable = "yes" if column.get("nullable") else "no"
        rows.append(
            "<tr>"
            f"<td><code>{esc(name)}</code>{badges}</td>"
            f"<td><code>{esc(column.get('type', ''))}</code></td>"
            f"<td>{nullable}</td>"
            f"<td><code>{esc(column.get('default') or '')}</code></td>"
            f"<td>{esc(column.get('comment') or '')}</td>"
            "</tr>"
        )
    return (
        "<table><thead><tr><th>Column</th><th>Type</th><th>Nullable</th>"
        "<th>Default</th><th>Comment</th></tr></thead>"
        f"<tbody>{''.join(rows)}</tbody></table>"
    )


def named_list(items: list[dict[str, Any]], trailing: list[str]) -> str:
    """Render a name/def list (constraints or indexes) as one <ul>, or empty."""
    if not items:
        return ""
    rows: list[str] = []
    for item in items:
        detail = " — ".join(
            esc(item.get(field) or "") for field in trailing if item.get(field)
        )
        rows.append(f"<li><code>{esc(item.get('name', ''))}</code> {detail}</li>")
    return f"<ul>{''.join(rows)}</ul>"


def relation_maps(
    schema: dict[str, Any],
) -> tuple[dict[str, list[dict[str, Any]]], dict[str, list[dict[str, Any]]]]:
    """Index relations by child (their parents) and by parent (their children)."""
    parents: dict[str, list[dict[str, Any]]] = {}
    children: dict[str, list[dict[str, Any]]] = {}
    qualified_by_bare: dict[str, str] = {}
    for table in schema.get("tables") or []:
        qualified_by_bare.setdefault(str(table.get("name", "")), qname(table))

    def normalize(name: str) -> str:
        """Map a relation endpoint to its qualified form when bare."""
        return qualified_by_bare.get(name, name)

    for relation in schema.get("relations") or []:
        child = normalize(str(relation.get("table", "")))
        parent = normalize(str(relation.get("parent_table", "")))
        normalized = {**relation, "table": child, "parent_table": parent}
        parents.setdefault(child, []).append(normalized)
        children.setdefault(parent, []).append(normalized)
    return parents, children


def tables_by_qname(schema: dict[str, Any]) -> dict[str, dict[str, Any]]:
    """Map qualified name to table dict for every table in one database."""
    return {qname(table): table for table in schema.get("tables") or []}


def table_section(table: dict[str, Any], database: str = "") -> str:
    """Render one schema table: heading, comment, columns, constraints, indexes."""
    qualified = qname(table)
    anchor = esc(qualified)
    lines = [f'<h2 id="{anchor}"><code>{esc(qualified)}</code></h2>']
    if database:
        lines.append(
            f'<p><a href="{esc(table_file(database, qualified))}">'
            "Relations picture</a></p>"
        )
    if table.get("comment"):
        lines.append(f"<p>{esc(table['comment'])}</p>")
    lines.append(f'<p class="muted">{esc(table.get("type", ""))}</p>')
    lines.append(columns_table(table))
    constraints = named_list(table.get("constraints") or [], ["type", "def"])
    if constraints:
        lines.append("<h3>Constraints</h3>")
        lines.append(constraints)
    indexes = named_list(table.get("indexes") or [], ["def"])
    if indexes:
        lines.append("<h3>Indexes</h3>")
        lines.append(indexes)
    return "\n".join(lines)


def relations_section(relations: list[dict[str, Any]], database: str = "") -> str:
    """Render the foreign-key relations of one database as a linked list."""
    if not relations:
        return ""
    rows: list[str] = []
    for relation in relations:
        child = str(relation.get("table", ""))
        parent = str(relation.get("parent_table", ""))
        child_cols = ",".join(str(c) for c in relation.get("columns") or [])
        parent_cols = ",".join(str(c) for c in relation.get("parent_columns") or [])
        child_ref = table_file(database, child) if database else f"#{child}"
        parent_ref = table_file(database, parent) if database else f"#{parent}"
        rows.append(
            f'<li><a href="{esc(child_ref)}"><code>{esc(child)}</code></a>'
            f" ({esc(child_cols)}) -&gt; "
            f'<a href="{esc(parent_ref)}"><code>{esc(parent)}</code></a>'
            f" ({esc(parent_cols)})</li>"
        )
    return "<h2>Relations</h2><ul>" + "".join(rows) + "</ul>"


def database_diagram(name: str, diagram: dict[str, str]) -> str:
    """Render the full ER diagram: the tbls SVG image, else Mermaid source."""
    if diagram.get("svg"):
        src = f"{esc(name)}.svg"
        img = f'<img class="diagram" src="{src}" alt="ER diagram for {esc(name)}">'
        return f"<h2>ER diagram</h2>{img}"
    mermaid = diagram.get("mermaid") or ""
    if mermaid:
        return f"<h2>ER diagram (Mermaid)</h2><pre>{esc(mermaid)}</pre>"
    return ""


def database_page(
    name: str,
    schema: dict[str, Any],
    diagram: dict[str, str],
) -> str:
    """Render one database page: table index, diagram, relations, table details."""
    tables = schema.get("tables") or []
    lines = ['<p><a href="index.html">All databases</a></p>', f"<h1>{esc(name)}</h1>"]
    if schema.get("desc"):
        lines.append(f"<p>{esc(schema['desc'])}</p>")
    lines.append(database_diagram(name, diagram))
    lines.append(f'<p><a href="{esc(name)}--graph.html">Open graph explorer</a></p>')
    overview_rows: list[str] = []
    for table in tables:
        qualified = qname(table)
        overview_rows.append(
            f'<tr><td><a href="{esc(table_file(name, qualified))}">'
            f"<code>{esc(qualified)}</code></a></td>"
            f"<td>{len(table.get('columns') or [])}</td>"
            f"<td>{esc(table.get('comment') or '')}</td>"
            f"<td>{esc(table.get('type', ''))}</td></tr>"
        )
    lines.append(
        "<table><thead><tr><th>Table</th><th>Columns</th><th>Comment</th><th>Type</th></tr></thead>"
        f"<tbody>{''.join(overview_rows)}</tbody></table>"
    )
    lines.append(relations_section(schema.get("relations") or [], name))
    lines.extend(table_section(table, name) for table in tables)
    return page(f"Schema: {name}", "\n".join(lines))


# --- Per-table relations picture (generated SVG: focus table in the middle) ---


def box_height(table: dict[str, Any]) -> int:
    """Height of one table box in the relations picture."""
    return HEAD_H + PAD + LINE_H * len(table.get("columns") or [])


def box_svg(
    x: int, y: int, table: dict[str, Any], href: str | None, accent: str
) -> list[str]:
    """One clickable table box: header plus column lines, PK/FK marked."""
    height = box_height(table)
    qualified = qname(table)
    constraints = table.get("constraints") or []
    pk_columns = key_columns(constraints, "PRIMARY KEY")
    fk_columns = key_columns(constraints, "FOREIGN KEY")
    parts: list[str] = []
    if href:
        parts.append(f'<a href="{esc(href)}">')
    parts.append(
        f'<rect x="{x}" y="{y}" width="{BOX_W}" height="{height}" rx="6" '
        f'fill="#23272f" stroke="{accent}" stroke-width="2"/>'
    )
    parts.append(
        f'<text x="{x + PAD}" y="{y + 18}" fill="#e8eaed" font-size="13" '
        f'font-weight="bold">{esc(qualified)}</text>'
    )
    parts.extend(column_lines(x, y, table, pk_columns, fk_columns))
    if href:
        parts.append("</a>")
    return parts


def column_lines(
    x: int, y: int, table: dict[str, Any], pk_columns: set[str], fk_columns: set[str]
) -> list[str]:
    """The column text lines inside one relations-picture box."""
    lines: list[str] = []
    for index, column in enumerate(table.get("columns") or []):
        name = str(column.get("name", ""))
        marks = (" PK" if name in pk_columns else "") + (
            " FK" if name in fk_columns else ""
        )
        cy = y + HEAD_H + PAD + (index + 1) * LINE_H - 4
        lines.append(
            f'<text x="{x + PAD}" y="{cy}" fill="#c9d1d9" font-size="11">'
            f"{esc(name)}: {esc(column.get('type', ''))}{esc(marks)}</text>"
        )
    return lines


def stack_boxes(
    parts: list[str], tables: list[dict[str, Any]], x: int, total_h: int, database: str
) -> dict[str, int]:
    """Append one column of boxes centred vertically; return qualified-to-y map."""
    heights = [box_height(t) for t in tables]
    gap = 16
    used = sum(heights) + gap * max(0, len(tables) - 1)
    y = PAD + max(0, (total_h - PAD * 2 - used) // 2)
    positions: dict[str, int] = {}
    for table, height in zip(tables, heights, strict=True):
        qualified = qname(table)
        positions[qualified] = y
        parts.extend(box_svg(x, y, table, table_file(database, qualified), "#58a6ff"))
        y += height + gap
    return positions


def edges_svg(
    relations: list[dict[str, Any]],
    side_x: int,
    focus_y: int,
    focus_h: int,
    side_ys: dict[str, int],
    by_qname: dict[str, dict[str, Any]],
    is_parent: bool,
) -> list[str]:
    """Connector paths (and column labels) between a side column and the focus."""
    parts: list[str] = []
    center_x = BOX_W + BOX_GAP
    focus_cy = focus_y + focus_h // 2
    for relation in relations:
        other = str(relation.get("parent_table" if is_parent else "table", ""))
        if other not in side_ys or other not in by_qname:
            continue
        side_cy = side_ys[other] + box_height(by_qname[other]) // 2
        x1, x2 = (BOX_W, center_x) if is_parent else (center_x + BOX_W, side_x)
        mid = (x1 + x2) // 2
        label = ", ".join(str(c) for c in relation.get("columns") or [])
        parent_label = ", ".join(str(c) for c in relation.get("parent_columns") or [])
        parts.append(
            f'<path d="M{x1},{side_cy} H{mid} V{focus_cy} H{x2}" fill="none" '
            f'stroke="#8ab4f8" stroke-width="1.5"/>'
        )
        parts.append(
            f'<text x="{mid}" y="{min(side_cy, focus_cy) - 3}" fill="#9aa3b2" '
            f'font-size="10" text-anchor="middle">'
            f"{esc(label)} → {esc(parent_label)}</text>"
        )
    return parts


def relations_svg(
    database: str,
    focus: dict[str, Any],
    parents: list[dict[str, Any]],
    children: list[dict[str, Any]],
    by_qname: dict[str, dict[str, Any]],
) -> str:
    """The focused relations picture: parents left, focus centre, children right."""
    parent_tables = [
        by_qname[str(r.get("parent_table", ""))]
        for r in parents
        if str(r.get("parent_table", "")) in by_qname
    ]
    child_tables = [
        by_qname[str(r.get("table", ""))]
        for r in children
        if str(r.get("table", "")) in by_qname
    ]
    center_x = BOX_W + BOX_GAP
    right_x = center_x + BOX_W + BOX_GAP
    total_w = right_x + BOX_W + PAD
    focus_h = box_height(focus)
    rows_h = max([focus_h] + [box_height(t) for t in parent_tables + child_tables])
    total_h = rows_h + PAD * 2
    focus_y = PAD + (rows_h - focus_h) // 2
    parts: list[str] = [
        (
            f'<svg class="relations" viewBox="0 0 {total_w} {total_h}" role="img" '
            f'aria-label="Relations of {esc(qname(focus))}" xmlns="http://www.w3.org/2000/svg">'
        )
    ]
    parent_ys = stack_boxes(parts, parent_tables, 0, total_h, database)
    child_ys = stack_boxes(parts, child_tables, right_x, total_h, database)
    parts.extend(box_svg(center_x, focus_y, focus, None, "#f0883e"))
    parts.extend(edges_svg(parents, 0, focus_y, focus_h, parent_ys, by_qname, True))
    parts.extend(
        edges_svg(children, right_x, focus_y, focus_h, child_ys, by_qname, False)
    )
    parts.append("</svg>")
    return "".join(parts)


def relation_links(
    relations: list[dict[str, Any]], database: str, outgoing: bool
) -> str:
    """Render in/out relation rows with links to the other table's page."""
    if not relations:
        return ""
    rows: list[str] = []
    for relation in relations:
        child = str(relation.get("table", ""))
        parent = str(relation.get("parent_table", ""))
        child_cols = ",".join(str(c) for c in relation.get("columns") or [])
        parent_cols = ",".join(str(c) for c in relation.get("parent_columns") or [])
        rows.append(
            f'<li><a href="{esc(table_file(database, child))}">'
            f"<code>{esc(child)}</code></a>"
            f" ({esc(child_cols)}) -&gt; "
            f'<a href="{esc(table_file(database, parent))}">'
            f"<code>{esc(parent)}</code></a>"
            f" ({esc(parent_cols)})</li>"
        )
    title = "References (foreign keys out)" if outgoing else "Referenced by"
    return f"<h3>{title}</h3><ul>{''.join(rows)}</ul>"


def table_page(
    database: str,
    table: dict[str, Any],
    parents: list[dict[str, Any]],
    children: list[dict[str, Any]],
    by_qname: dict[str, dict[str, Any]],
) -> str:
    """Render one table page: relations picture first, then its details."""
    qualified = qname(table)
    lines = [
        (
            '<nav class="crumb"><a href="index.html">All databases</a> / '
            f'<a href="{esc(database)}.html">{esc(database)}</a> / '
            f"<code>{esc(qualified)}</code></nav>"
        ),
        f"<h1><code>{esc(qualified)}</code></h1>",
    ]
    if table.get("comment"):
        lines.append(f"<p>{esc(table['comment'])}</p>")
    lines.append(f'<p class="muted">{esc(table.get("type", ""))}</p>')
    if parents or children:
        lines.append("<h2>Relations picture</h2>")
        explorer = f"{esc(database)}--graph.html#{esc(qualified)}"
        lines.append(f'<p><a href="{explorer}">Open in graph explorer</a></p>')
        lines.append(relations_svg(database, table, parents, children, by_qname))
    lines.append(relation_links(parents, database, True))
    lines.append(relation_links(children, database, False))
    lines.append("<h2>Columns</h2>")
    lines.append(columns_table(table))
    constraints = named_list(table.get("constraints") or [], ["type", "def"])
    if constraints:
        lines.append("<h3>Constraints</h3>")
        lines.append(constraints)
    indexes = named_list(table.get("indexes") or [], ["def"])
    if indexes:
        lines.append("<h3>Indexes</h3>")
        lines.append(indexes)
    return page(f"{qualified} · {database}", "\n".join(lines))


def graph_data(schema: dict[str, Any]) -> dict[str, Any]:
    """The explorer's JSON: tables with columns, and FK edges between them."""
    tables: dict[str, Any] = {}
    for table in schema.get("tables") or []:
        constraints = table.get("constraints") or []
        pk_columns = key_columns(constraints, "PRIMARY KEY")
        fk_columns = key_columns(constraints, "FOREIGN KEY")
        tables[qname(table)] = {
            "columns": [
                {
                    "name": str(c.get("name", "")),
                    "type": str(c.get("type", "")),
                    "pk": str(c.get("name", "")) in pk_columns,
                    "fk": str(c.get("name", "")) in fk_columns,
                }
                for c in table.get("columns") or []
            ]
        }
    edges = [
        {
            "child": str(r.get("table", "")),
            "columns": [str(c) for c in r.get("columns") or []],
            "parent": str(r.get("parent_table", "")),
            "parentColumns": [str(c) for c in r.get("parent_columns") or []],
        }
        for r in schema.get("relations") or []
    ]
    first = next(iter(tables), "")
    return {"tables": tables, "edges": edges, "first": first}


def graph_page(database: str, schema: dict[str, Any]) -> str:
    """Render the interactive explorer shell; graph.js does the drawing."""
    controls = "".join(
        f'<button type="button" class="logout" id="{bid}">{label}</button>'
        for bid, label in [
            ("depth-out", "Fewer steps"),
            ("depth-in", "More steps"),
            ("zoom-out", "Zoom out"),
            ("zoom-in", "Zoom in"),
            ("zoom-reset", "Reset view"),
        ]
    )
    payload = json.dumps(graph_data(schema), ensure_ascii=True).replace("<", "\\u003c")
    body = "\n".join(
        [
            (
                '<nav class="crumb"><a href="index.html">All databases</a> / '
                f'<a href="{esc(database)}.html">{esc(database)}</a> / graph</nav>'
            ),
            f"<h1>{esc(database)} relations graph</h1>",
            (
                '<p class="muted">Click a table to centre the graph on it. '
                "Drag to pan, Ctrl+wheel to zoom.</p>"
            ),
            f'<p class="graph-controls">{controls}</p>',
            '<p class="muted" id="status" role="status"></p>',
            '<div id="viewport"><svg id="graph" role="img"></svg></div>',
            f'<script type="application/json" id="graph-data">{payload}</script>',
            '<script src="graph.js"></script>',
        ]
    )
    return page(f"{database} graph · Schema docs", body)


def index_page(names: list[str], counts: dict[str, int], generated_at: str) -> str:
    """Render the site index: one row per database with its table count."""
    rows: list[str] = []
    for name in names:
        rows.append(
            f'<tr><td><a href="{esc(name)}.html">{esc(name)}</a></td>'
            f"<td>{counts.get(name, 0)}</td></tr>"
        )
    body = "\n".join(
        [
            "<h1>Database schemas</h1>",
            f'<p class="muted">Generated {esc(generated_at)} by tbls.</p>',
            (
                "<table><thead><tr><th>Database</th><th>Tables</th></tr></thead>"
                f"<tbody>{''.join(rows)}</tbody></table>"
            ),
        ]
    )
    return page("Database schemas", body)


def render_site(
    schemas: dict[str, dict[str, Any]],
    generated_at: str,
    diagrams: dict[str, dict[str, str]] | None = None,
) -> dict[str, str]:
    """Render the whole site: index, one page per database, one page per table."""
    diagrams = diagrams or {}
    pages: dict[str, str] = {}
    counts: dict[str, int] = {}
    for name, schema in schemas.items():
        counts[name] = len(schema.get("tables") or [])
        pages[f"{name}.html"] = database_page(name, schema, diagrams.get(name) or {})
        pages[f"{name}--graph.html"] = graph_page(name, schema)
        parents, children = relation_maps(schema)
        by_qname = tables_by_qname(schema)
        for table in schema.get("tables") or []:
            qualified = qname(table)
            pages[table_file(name, qualified)] = table_page(
                name,
                table,
                parents.get(qualified, []),
                children.get(qualified, []),
                by_qname,
            )
    pages["index.html"] = index_page(sorted(schemas), counts, generated_at)
    return pages
