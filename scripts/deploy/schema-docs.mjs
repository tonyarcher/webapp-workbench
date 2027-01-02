// tbls schema docs generation and root index for /schemas/.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

export function createSchemaDocs(ctx, shell) {
    // Plugin list: one JSON entry per database (or service) that the stack owns
    // but that has no Blood migration directory. Keep this file free of hardcoded
    // DB names by loading it from deploy/schema-docs-plugins.json when present.
    const pluginFile = join(ctx.root, 'deploy', 'schema-docs-plugins.json');
    const SCHEMA_DOC_PLUGINS = existsSync(pluginFile) ? JSON.parse(readFileSync(pluginFile, 'utf8')) : {};

    function postgresDsn(db) {
        return (
            'postgres://' +
            (ctx.env.POSTGRES_USER || 'rss') +
            ':' +
            (ctx.env.POSTGRES_PASSWORD || 'rss') +
            '@' +
            (ctx.env.POSTGRES_HOST || '127.0.0.1') +
            ':' +
            (ctx.env.POSTGRES_HOST_PORT || '15432') +
            '/' +
            db +
            '?sslmode=disable'
        );
    }

    const PAGE_STYLE =
        'body{font-family:system-ui,sans-serif;max-width:56rem;margin:3rem auto;padding:0 1rem;line-height:1.6;color:var(--text,#1b1f27);background:var(--bg,#fff)}' +
        'a{color:#2563eb}li{margin:.3rem 0}details{border-bottom:1px solid #dde3ec;padding:.4rem 0}summary{cursor:pointer;font-weight:600}' +
        'code{background:#f1f5f9;padding:.1rem .3rem;border-radius:3px}th,td{text-align:left;padding:.2rem .6rem}';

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
${body}
</body>
</html>
`;
    }

    function escapeHtml(value) {
        return String(value).replace(
            /[&<>"']/g,
            (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char],
        );
    }

    /** Build a navigable HTML page from tbls' schema.json for one database. */
    function writeDbIndex(dbDir, dbName) {
        const jsonFile = join(dbDir, 'schema.json');
        let tables = [];
        if (existsSync(jsonFile)) {
            const schema = JSON.parse(readFileSync(jsonFile, 'utf8'));
            tables = Array.isArray(schema.tables) ? schema.tables : [];
        }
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
                const links = [
                    existsSync(join(dbDir, `${name}.md`))
                        ? `<a href="./${encodeURIComponent(name)}.md">markdown</a>`
                        : '',
                    existsSync(join(dbDir, `${name}.svg`))
                        ? `<a href="./${encodeURIComponent(name)}.svg">diagram</a>`
                        : '',
                ]
                    .filter(Boolean)
                    .join(' · ');
                return `<details id="${escapeHtml(short)}"><summary><a href="#${escapeHtml(short)}">${escapeHtml(name)}</a> <small>(${columns.length} columns)</small></summary><p>${links}</p><table><thead><tr><th>Column</th><th>Type</th><th>Null</th></tr></thead><tbody>${cols}</tbody></table></details>`;
            })
            .join('\n');
        const top = [
            `<p><a href="../">← All databases</a> · <a href="./README.md">README</a> · <a href="./schema.json">schema.json</a> · <a href="./schema.svg">ER diagram</a></p>`,
            `<h1>${escapeHtml(dbName)} schema</h1>`,
            `<p>${tables.length} tables</p>`,
        ].join('\n');
        writeFileSync(
            join(dbDir, 'index.html'),
            htmlPage(`${dbName} schema`, `${top}\n${rows || '<p>No tables found.</p>'}`),
        );
    }

    /** Root index for /schemas/ linking to every generated per-database document. */
    function writeSchemaDocsIndex(target) {
        const names = readdirSync(target, { withFileTypes: true })
            .filter((entry) => entry.isDirectory() && /^[a-z0-9_-]+$/.test(entry.name))
            .map((entry) => entry.name)
            .sort();
        for (const name of names) writeDbIndex(join(target, name), name);
        const body = names.length
            ? `<ul>\n${names.map((name) => `<li><a href="./${name}/index.html">${name}</a></li>`).join('\n')}\n</ul>`
            : '<p>No schema docs generated yet. Run a deploy with tbls and POSTGRES_HOST configured.</p>';
        writeFileSync(join(target, 'index.html'), htmlPage('Schema docs', `<h1>Schema docs</h1>\n${body}`));
    }

    function generateSchemaDocs(engineIsRemote) {
        if (ctx.env.SCHEMA_DOCS_AUTO === '0') return;
        if (!shell.hasTool('tbls')) return;
        // The WSL engine publishes Postgres on its own loopback, which a Windows
        // tbls.exe cannot reach even when launched from inside WSL (Windows binaries
        // use the Windows network stack).
        if (engineIsRemote) {
            console.log('Schema docs skipped: WSL engine loopback is not reachable from Windows tbls.');
            return;
        }
        const defaultDatabases = 'times_up,stock,calendar,radio,silo,fitness,users,forgejo';
        const pluginDatabases = Object.keys(SCHEMA_DOC_PLUGINS);
        const source = (ctx.env.SCHEMA_DOCS_DATABASES || [defaultDatabases, ...pluginDatabases].join(',')).trim();
        const databases = [
            ...new Set(
                source
                    .split(',')
                    .map((s) => s.trim())
                    .filter(Boolean),
            ),
        ];
        const outDir = join(ctx.root, 'deploy', 'schema-docs-out');
        mkdirSync(outDir, { recursive: true });
        for (const db of databases) {
            const result = spawnSync('tbls', ['doc', postgresDsn(db), join(outDir, db), '--force', '--rm-dist'], {
                cwd: ctx.root,
                stdio: 'inherit',
                env: ctx.env,
            });
            if (result.error) throw new Error('tbls: ' + result.error.message);
            if (result.status !== 0) process.exit(result.status ?? 1);
        }
        writeSchemaDocsIndex(outDir);
    }

    return { generateSchemaDocs, writeSchemaDocsIndex };
}
