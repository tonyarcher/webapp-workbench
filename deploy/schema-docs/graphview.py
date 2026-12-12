# Graph machinery for the schema-docs renderer: shared page primitives, the
# static per-table relations picture, and the interactive explorer shell.
# Split out of render.py when it crossed the 500-line ceiling; render.py
# imports from here. Pure and stdlib-only (see tools/schema_docs_test.py).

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
