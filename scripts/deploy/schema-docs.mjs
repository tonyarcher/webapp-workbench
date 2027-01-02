// Generate tbls schema docs and stage them with the apps/schema-docs renderer.

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderDbPage, renderRootIndex } from '../../apps/schema-docs/render.mjs';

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

    /** Root index for /schemas/ plus one interactive HTML page per database. */
    function writeSchemaDocsIndex(target) {
        const names = readdirSync(target, { withFileTypes: true })
            .filter((entry) => entry.isDirectory() && /^[a-z0-9_-]+$/.test(entry.name))
            .map((entry) => entry.name)
            .sort();
        for (const name of names) {
            const dbDir = join(target, name);
            const jsonFile = join(dbDir, 'schema.json');
            const schema = existsSync(jsonFile) ? JSON.parse(readFileSync(jsonFile, 'utf8')) : {};
            const artifacts = new Set(readdirSync(dbDir));
            writeFileSync(join(dbDir, 'index.html'), renderDbPage(name, schema, artifacts));
        }
        writeFileSync(join(target, 'index.html'), renderRootIndex(names));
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
