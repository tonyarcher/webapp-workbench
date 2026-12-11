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

import sys
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent))
from graphview import (
    esc,
    graph_page,
    key_columns,
    page,
    qname,
    relations_svg,
    table_file,
)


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
