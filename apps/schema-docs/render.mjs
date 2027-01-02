// Pure HTML renderer for the schema-docs site. No filesystem or process access.
const PAGE_STYLE = [
    ':root{color-scheme:dark}',
    'body{margin:0;padding:2rem 1rem;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;background:#1b1e24;color:#e8eaed}',
    'main{max-width:76rem;margin:0 auto}a{color:#8ab4f8}',
    'nav.crumb{margin-bottom:1rem;color:#9aa3b2;display:flex;gap:.75rem;flex-wrap:wrap}',
    'h1{font-size:1.8rem;margin:.5rem 0}.muted{color:#9aa3b2;font-size:.9rem}',
    'table{border-collapse:collapse;margin:.75rem 0 1.25rem;width:100%}',
    'th,td{border:1px solid #3a3f4a;padding:.35rem .6rem;text-align:left;vertical-align:top}',
    'th{background:#23272f}tbody tr:nth-child(even){background:#20242c}',
    'code{font-family:ui-monospace,Consolas,monospace;font-size:.9em;background:#14161b;padding:.1rem .3rem;border-radius:4px}',
    '.toolbar{display:flex;gap:.5rem;align-items:center;flex-wrap:wrap;margin:1rem 0 .5rem}',
    '.toolbar input,.toolbar select,.toolbar button{font:inherit;background:#2b303a;color:#e8eaed;border:1px solid #3a3f4a;border-radius:6px;padding:.35rem .6rem}',
    '.toolbar button{cursor:pointer}.toolbar button:hover{border-color:#8ab4f8}',
    '.toolbar label{color:#9aa3b2;font-size:.85rem}',
    '#graph-viewport{height:min(68vh,44rem);overflow:hidden;position:relative;border:1px solid #3a3f4a;border-radius:10px;background:#14161b;cursor:grab;touch-action:none}',
    '#graph-viewport:active{cursor:grabbing}',
    '#graph-canvas{position:absolute;top:0;left:0;transform-origin:0 0;will-change:transform}',
    '#graph-status{font-size:.8rem;color:#9aa3b2;margin:.35rem 0 1rem}',
    '.er-node rect{fill:#23272f;stroke:#3a3f4a;stroke-width:1.4}',
    '.er-node .er-head{fill:#2b303a;stroke:#8ab4f8;stroke-opacity:.35}',
    '.er-node.active rect{stroke:#8ab4f8;stroke-width:2.2}',
    '.er-node.dim{opacity:.35}',
    '.er-name{fill:#e8eaed;font:600 12px system-ui,sans-serif}',
    '.er-count{fill:#9aa3b2;font:11px ui-monospace,monospace}',
    '.er-col{fill:#c8d0dc;font:11px ui-monospace,monospace}',
    '.er-col.pk{fill:#f6c177}',
    '.er-type{fill:#7d8798;font:10px ui-monospace,monospace}',
    '.er-edge{fill:none;stroke:#5a6577;stroke-width:1.4}',
    '.er-edge.active{stroke:#8ab4f8;stroke-width:2}',
    '.er-card{fill:#9aa3b2;font:10px ui-monospace,monospace}',
    'details{border-bottom:1px solid #3a3f4a;padding:.45rem 0}summary{cursor:pointer;font-weight:600}',
    '.diagram,.thumb{max-width:100%;height:auto;display:block;margin:.6rem 0;border:1px solid #3a3f4a;border-radius:8px;background:#fff}',
    '@media(prefers-reduced-motion:reduce){#graph-canvas{transition:none!important}}',
].join('');

const MAX_PREVIEW_COLUMNS = 12;

export function escapeHtml(value) {
    return String(value ?? '').replace(
        /[&<>"']/g,
        (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char],
    );
}

function htmlPage(title, body) {
    return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>${PAGE_STYLE}</style>
</head>
<body>
<main>
${body}
</main>
</body>
</html>
`;
}

/** Compact graph payload consumed by apps/schema-docs/explorer.js. */
export function graphPayload(schema) {
    const tables = (schema.tables || []).map((table) => {
        const name = String(table.name || '');
        const short = name.includes('.') ? name.slice(name.indexOf('.') + 1) : name;
        const columns = (table.columns || []).map((column) => ({
            name: String(column.name || ''),
            type: String(column.type || ''),
        }));
        const pk = (table.constraints || [])
            .filter((constraint) => {
                const type = String(constraint.type || '')
                    .trim()
                    .toUpperCase();
                return type === 'PRIMARY KEY' || type === 'P';
            })
            .flatMap((constraint) => (Array.isArray(constraint.columns) ? constraint.columns : []));
        return { name, short, columns: columns.slice(0, MAX_PREVIEW_COLUMNS), columnCount: columns.length, pk };
    });
    const relations = (schema.relations || []).map((edge) => ({
        from: String(edge.table || ''),
        to: String(edge.parent_table || ''),
        cardinality: String(edge.cardinality || ''),
    }));
    return JSON.stringify({ tables, relations }).replace(/</g, '\\u003c');
}

/**
 * Render one database page from a parsed tbls schema.json and the names of
 * sibling artifacts present on disk. All URLs are absolute /schemas/... paths
 * so they never depend on a document base URI.
 */
export function renderDbPage(dbName, schema, artifacts = new Set()) {
    const base = `/schemas/${encodeURIComponent(dbName)}`;
    const tables = Array.isArray(schema.tables) ? schema.tables : [];
    const relations = Array.isArray(schema.relations) ? schema.relations : [];
    const rows = tables
        .map((table) => {
            const name = String(table.name || '');
            const short = name.includes('.') ? name.slice(name.indexOf('.') + 1) : name;
            const columns = Array.isArray(table.columns) ? table.columns : [];
            const cols = columns
                .map(
                    (column) =>
                        `<tr><td><code>${escapeHtml(column.name)}</code></td><td>${escapeHtml(column.type)}</td><td>${column.nullable ? 'nullable' : 'not null'}</td></tr>`,
                )
                .join('\n');
            const mdPath = `${base}/${encodeURIComponent(name)}.md`;
            const svgPath = `${base}/${encodeURIComponent(name)}.svg`;
            const links = [
                artifacts.has(`${name}.md`) ? `<a href="${mdPath}">markdown</a>` : '',
                artifacts.has(`${name}.svg`) ? `<a href="${svgPath}">diagram</a>` : '',
            ]
                .filter(Boolean)
                .join(' | ');
            const thumb = artifacts.has(`${name}.svg`)
                ? `<a href="${svgPath}"><img class="thumb" src="${svgPath}" alt="${escapeHtml(name)} diagram" loading="lazy"></a>`
                : '';
            return `<details id="${escapeHtml(short)}"><summary><a href="#${escapeHtml(short)}">${escapeHtml(name)}</a> <span class="muted">(${columns.length} columns)</span></summary><p>${links}</p>${thumb}<table><thead><tr><th>Column</th><th>Type</th><th>Null</th></tr></thead><tbody>${cols}</tbody></table></details>`;
        })
        .join('\n');
    const erSvg = `${base}/schema.svg`;
    const erDiagram = artifacts.has('schema.svg')
        ? `<h2>ER diagram</h2><a href="${erSvg}"><img class="diagram" src="${erSvg}" alt="ER diagram for ${escapeHtml(dbName)}" loading="lazy"></a>`
        : '';
    const top = [
        `<nav class="crumb"><a href="/schemas/">All databases</a> | <a href="${base}/README.md">README</a> | <a href="${base}/schema.json">schema.json</a> | <a href="${erSvg}">schema.svg</a></nav>`,
        `<h1>${escapeHtml(dbName)} schema</h1>`,
        `<p class="muted">${tables.length} tables · ${relations.length} relations</p>`,
        '<div class="toolbar"><label for="graph-focus">Focus</label><input id="graph-focus" list="graph-table-list" placeholder="table name" aria-label="Focus table">',
        '<datalist id="graph-table-list"></datalist>',
        '<label for="graph-depth">Depth</label><select id="graph-depth" aria-label="Relation depth"><option value="1">1</option><option value="2" selected>2</option><option value="3">3</option><option value="4">4</option></select>',
        '<button id="graph-fit" type="button">Fit</button><button id="graph-zoom-in" type="button" aria-label="Zoom in">+</button><button id="graph-zoom-out" type="button" aria-label="Zoom out">−</button></div>',
        '<div id="graph-viewport" tabindex="0" aria-label="Interactive ER graph"><div id="graph-canvas"></div></div>',
        '<p id="graph-status" class="muted"></p>',
        `<script id="graph-data" type="application/json">${graphPayload(schema)}</script>`,
        '<script src="/schemas/explorer.js" defer></script>',
        erDiagram,
        '<h2>Tables</h2>',
    ].join('\n');
    return htmlPage(`${dbName} schema`, `${top}\n${rows || '<p>No tables found.</p>'}`);
}

export function renderRootIndex(dbNames) {
    const names = [...dbNames].sort();
    const body = names.length
        ? `<ul>\n${names.map((name) => `<li><a href="/schemas/${encodeURIComponent(name)}/">${escapeHtml(name)}</a></li>`).join('\n')}\n</ul>`
        : '<p>No schema docs generated yet. Run a deploy with tbls and POSTGRES_HOST configured.</p>';
    return htmlPage('Schema docs', `<h1>Schema docs</h1>\n${body}`);
}
