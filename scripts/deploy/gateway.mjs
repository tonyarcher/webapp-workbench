// Normalize the rendered gateway nginx config and write the launcher catalog.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export function checkGateway(ctx) {
    if (!ctx.env.S3_BUCKET) throw new Error('S3_BUCKET is required (set it in deploy/.env)');
    if (!existsSync(ctx.confPath)) {
        throw new Error(
            'deploy/nginx/default.conf is missing. Restore it from the last deploy before running bun scripts/deploy.mjs.',
        );
    }
    const rendered = readFileSync(ctx.confPath, 'utf8');
    // Exact-location aliases ending in /index.html make nginx's default
    // `index index.html` append a second index.html (500 on app roots), while
    // directory aliases make nginx look under its default root (404). Serve the
    // baked document directly with try_files instead.
    // The gateway template's @@SCHEMA_DOCS@@ block is rendered externally and
    // lacks per-database /schemas/<db>/... support; normalize it here on every
    // deploy so regenerating default.conf cannot undo the rewrite (issue #739).
    const normalized = rendered
        .replace(
            /^(\s*)try_files \/usr\/share\/nginx\/assets\/apps\/([^/\s]+)\/index\.html =404;\r?$/gm,
            '$1root /usr/share/nginx/assets;\n$1try_files /apps/$2/index.html =404;',
        )
        .replace(
            /^(\s*)alias \/usr\/share\/nginx\/assets\/apps\/([^/\s]+)\/;\r?$/gm,
            '$1root /usr/share/nginx/assets;\n$1try_files /apps/$2/index.html =404;',
        )
        .replace(
            /^(\s*)alias (\/usr\/share\/nginx\/assets\/apps\/([^/\s]+)\/index\.html);\r?$/gm,
            '$1root /usr/share/nginx/assets;\n$1try_files /apps/$3/index.html =404;',
        )
        .replace(
            /(location \/schemas\/ \{\r?\n\s*root \/usr\/share\/nginx\/assets;\r?\n)\s*try_files \/apps\/schema-docs\/index\.html =404;/g,
            '$1rewrite ^/schemas/(.*)$ /apps/schema-docs/$1 break;\n        try_files $uri $uri/index.html =404;',
        )
        .replace(
            /(location \/schemas\/ \{[^}]*?)\n\s*try_files \$uri =404;/g,
            '$1\n        try_files $uri $uri/index.html =404;',
        );
    if (normalized !== rendered) writeFileSync(ctx.confPath, normalized);
    if (!normalized.includes('location ^~ /') || !normalized.includes('/assets/')) {
        throw new Error(
            'deploy/nginx/default.conf is missing app locations or asset routes. ' +
                'Restore it from the last deploy before running bun scripts/deploy.mjs.',
        );
    }
    const launcher = [{ id: 'gateway', label: 'Gateway', path: '/' }];
    for (const app of ctx.catalog.apps) {
        if (!app.label) continue;
        launcher.push({ id: app.id, label: app.label, path: app.gatewayPath || app.basePath });
    }
    mkdirSync(join(ctx.root, 'deploy', 'hello'), { recursive: true });
    writeFileSync(join(ctx.root, 'deploy', 'hello', 'apps.json'), JSON.stringify(launcher, null, 4) + '\n');
}
