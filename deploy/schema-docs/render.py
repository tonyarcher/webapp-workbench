# Static schema-docs renderer: tbls JSON in, one HTML page per database out.
#
# Pure and stdlib-only so the runner image stays small and the rendering is
# unit-testable without a database (see tools/schema_docs_test.py). The output
# is deliberately script-free: no JavaScript, one inline stylesheet, so the
# gateway can serve it under a strict Content-Security-Policy.
#
# Run by deploy/schema-docs/run.py inside the schema-docs image. Not run by hand.

from __future__ import annotations

import html
from typing import Any

STYLE = """
:root { color-scheme: dark; }
body { margin: 0; padding: 2rem 1rem;
  font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  background: #1b1e24; color: #e8eaed; }
main { max-width: 64rem; margin: 0 auto; }
a { color: #8ab4f8; }
table { border-collapse: collapse; margin: 0.75rem 0 1.5rem; width: 100%; }
th, td { border: 1px solid #3a3f4a; padding: 0.35rem 0.6rem;
  text-align: left; vertical-align: top; }
th { background: #23272f; }
code, pre { font-family: ui-monospace, Consolas, monospace; font-size: 0.9em; }
pre { background: #14161b; padding: 1rem; overflow-x: auto; border-radius: 8px; }
.badge { background: #2b303a; border-radius: 4px; padding: 0 0.3rem;
  font-size: 0.8em; font-weight: 600; }
img.diagram { max-width: 100%; background: #fff; border-radius: 8px; }
.muted { color: #9aa3b2; }
""".strip()


def esc(value: object) -> str:
    """Escape one interpolated value for HTML text or attribute context."""
    return html.escape(str(value), quote=True)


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


def table_section(table: dict[str, Any]) -> str:
    """Render one schema table: heading, comment, columns, constraints, indexes."""
    qualified = f"{table.get('schema', '')}.{table.get('name', '')}".strip(".")
    anchor = esc(qualified)
    lines = [f'<h2 id="{anchor}"><code>{esc(qualified)}</code></h2>']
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


def relations_section(relations: list[dict[str, Any]]) -> str:
    """Render the foreign-key relations of one database as a list."""
    if not relations:
        return ""
    rows: list[str] = []
    for relation in relations:
        child = ",".join(str(c) for c in relation.get("columns") or [])
        parent = ",".join(str(c) for c in relation.get("parent_columns") or [])
        rows.append(
            f"<li><code>{esc(relation.get('table', ''))}</code> ({esc(child)})"
            f" -&gt; <code>{esc(relation.get('parent_table', ''))}</code>"
            f" ({esc(parent)})</li>"
        )
    return "<h2>Relations</h2><ul>" + "".join(rows) + "</ul>"


def database_diagram(name: str, diagram: dict[str, str]) -> str:
    """Render the ER diagram: tbls SVG when present, else the Mermaid source."""
    if diagram.get("svg"):
        src = f"{esc(name)}.svg"
        img = f'<img class="diagram" src="{src}" alt="ER diagram for {esc(name)}">'
        return f"<h2>ER diagram</h2>{img}"
    mermaid = diagram.get("mermaid") or ""
    if mermaid:
        return f"<h2>ER diagram (Mermaid)</h2><pre>{esc(mermaid)}</pre>"
    return ""


def database_page(name: str, schema: dict[str, Any], diagram: dict[str, str]) -> str:
    """Render one database page: table index, diagram, relations, table sections."""
    tables = schema.get("tables") or []
    lines = ['<p><a href="index.html">All databases</a></p>', f"<h1>{esc(name)}</h1>"]
    if schema.get("desc"):
        lines.append(f"<p>{esc(schema['desc'])}</p>")
    lines.append(database_diagram(name, diagram))
    overview_rows: list[str] = []
    for table in tables:
        qualified = f"{table.get('schema', '')}.{table.get('name', '')}".strip(".")
        overview_rows.append(
            f'<tr><td><a href="#{esc(qualified)}">'
            f"<code>{esc(qualified)}</code></a></td>"
            f"<td>{len(table.get('columns') or [])}</td>"
            f"<td>{esc(table.get('comment') or '')}</td>"
            f"<td>{esc(table.get('type', ''))}</td></tr>"
        )
    lines.append(
        "<table><thead><tr><th>Table</th><th>Columns</th><th>Comment</th><th>Type</th></tr></thead>"
        f"<tbody>{''.join(overview_rows)}</tbody></table>"
    )
    lines.append(relations_section(schema.get("relations") or []))
    lines.extend(table_section(table) for table in tables)
    return page(f"Schema: {name}", "\n".join(lines))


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
    """Render the whole site: index.html plus one <database>.html per database."""
    diagrams = diagrams or {}
    pages: dict[str, str] = {}
    counts: dict[str, int] = {}
    for name, schema in schemas.items():
        counts[name] = len(schema.get("tables") or [])
        pages[f"{name}.html"] = database_page(name, schema, diagrams.get(name) or {})
    pages["index.html"] = index_page(sorted(schemas), counts, generated_at)
    return pages
