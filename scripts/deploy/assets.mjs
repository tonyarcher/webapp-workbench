// Workspace dist resolution and staging of built assets for the gateway image.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export function createAssets(ctx) {
    // Map npm package names to workspace directories (apps.json stores names, not paths).
    const packageDirs = new Map();
    const manifestRoot = JSON.parse(readFileSync(join(ctx.root, 'package.json'), 'utf8'));
    for (const pattern of manifestRoot.workspaces) {
        const parent = pattern.endsWith('/*') ? pattern.slice(0, -2) : pattern;
        const dirs = pattern.endsWith('/*')
            ? readdirSync(join(ctx.root, parent)).map((entry) => join(parent, entry))
            : [parent];
        for (const dir of dirs) {
            const manifestPath = join(ctx.root, dir, 'package.json');
            if (existsSync(manifestPath)) {
                const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
                packageDirs.set(manifest.name, dir);
            }
        }
    }

    /** Dist directory for a catalog app: the app workspace with a dist/index.html. */
    function distDirOf(app) {
        for (const workspaceName of app.workspaces || []) {
            const dir = packageDirs.get(workspaceName);
            if (!dir) continue;
            const candidate = join(ctx.root, dir, 'dist', 'index.html');
            if (existsSync(candidate)) return join(ctx.root, dir, 'dist');
        }
        return null;
    }

    /** Render the #app-config origins baked into an API-backed app's index.html. */
    function renderedAppConfig(app) {
        const publicOrigin = (ctx.env.PUBLIC_ORIGIN || '').replace(/\/+$/, '');
        const route = Object.entries(ctx.catalog.apiRoutes || {}).find(
            ([, info]) => info.path === `${app.basePath}api/`,
        );
        if (!publicOrigin || !route) return null;
        const [service] = route;
        const override = ctx.env[`${service.replace(/-/g, '_').toUpperCase()}_API_BASE`];
        const apiBase = override || `${publicOrigin}${app.basePath}api`;
        const identityBase = (ctx.env.OAUTH_PUBLIC_BASE || `${publicOrigin}/user-api`).replace(
            '${PUBLIC_ORIGIN}',
            publicOrigin,
        );
        return JSON.stringify({ apiBase, identityBase });
    }

    /**
     * Stage built assets for the gateway image. Nginx rewrites /<app>/assets/<file>
     * to /apps/<app>/<file>, so dist/ and dist/assets/ are flattened into one
     * directory per app under deploy/assets/apps/.
     */
    function stageLocalAssets(writeSchemaDocsIndex) {
        const assetsRoot = join(ctx.root, 'deploy', 'assets', 'apps');
        for (const app of ctx.catalog.apps) {
            const dist = distDirOf(app);
            if (!dist || !app.basePath) continue;
            const key = app.basePath.replace(/^\/+|\/+$/g, '');
            const target = join(assetsRoot, key);
            rmSync(target, { recursive: true, force: true });
            mkdirSync(target, { recursive: true });
            for (const entry of readdirSync(dist, { withFileTypes: true })) {
                if (entry.isDirectory()) {
                    if (entry.name === 'assets') cpSync(join(dist, 'assets'), target, { recursive: true, force: true });
                } else {
                    cpSync(join(dist, entry.name), join(target, entry.name), { force: true });
                }
            }
            // Vite emits root-relative /assets/... links; the gateway serves each
            // app under its basePath, so prefix those links in the document and
            // fill in the runtime API/identity origins for API-backed apps.
            const base = app.basePath.endsWith('/') ? app.basePath : `${app.basePath}/`;
            const indexPath = join(target, 'index.html');
            if (existsSync(indexPath)) {
                let renderedIndex = readFileSync(indexPath, 'utf8').replace(
                    /((?:src|href)=")\/(assets\/|favicon\.svg|icon-\d+\.png|manifest\.webmanifest|sw\.js)/g,
                    `$1${base}$2`,
                );
                const config = renderedAppConfig(app);
                if (config) {
                    renderedIndex = renderedIndex.replace(
                        /(<script id="app-config" type="application\/json">)[\s\S]*?(<\/script>)/,
                        `$1${config}$2`,
                    );
                }
                writeFileSync(indexPath, renderedIndex);
            }
        }
        const docs = join(ctx.root, 'deploy', 'schema-docs-out');
        const docsTarget = join(assetsRoot, 'schema-docs');
        rmSync(docsTarget, { recursive: true, force: true });
        mkdirSync(docsTarget, { recursive: true });
        if (existsSync(docs)) cpSync(docs, docsTarget, { recursive: true, force: true });
        writeSchemaDocsIndex(docsTarget);
        cpSync(join(ctx.root, 'apps', 'schema-docs', 'explorer.js'), join(docsTarget, 'explorer.js'), { force: true });
    }

    return { distDirOf, renderedAppConfig, stageLocalAssets };
}
