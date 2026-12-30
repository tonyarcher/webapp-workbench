// Host JS build: bakes APP_BASE_PATH from apps.json for each app workspace.
// Usage: bun scripts/build-js.mjs
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const catalog = JSON.parse(readFileSync(join(root, 'apps.json'), 'utf8'));
const manifestRoot = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));

const packageDirs = new Map();
for (const pattern of manifestRoot.workspaces) {
    const parent = pattern.endsWith('/*') ? pattern.slice(0, -2) : pattern;
    const dirs = pattern.endsWith('/*')
        ? readdirSync(join(root, parent)).map((entry) => join(parent, entry))
        : [parent];
    for (const dir of dirs) {
        const manifestPath = join(root, dir, 'package.json');
        if (existsSync(manifestPath)) {
            packageDirs.set(JSON.parse(readFileSync(manifestPath, 'utf8')).name, dir);
        }
    }
}

const appByWorkspace = new Map();
for (const app of catalog.apps) {
    for (const name of app.workspaces || []) {
        // The app's own workspace is last; earlier entries are shared libraries.
        appByWorkspace.set(name, app);
    }
}

for (const [name, dir] of packageDirs) {
    const manifest = JSON.parse(readFileSync(join(root, dir, 'package.json'), 'utf8'));
    if (!manifest.scripts?.build) continue;
    const app = appByWorkspace.get(name);
    const result = spawnSync('bun', ['run', '--filter', name, 'build'], {
        cwd: root,
        stdio: 'inherit',
        env: { ...process.env, APP_BASE_PATH: app?.basePath || '' },
    });
    if (result.status !== 0) process.exit(result.status ?? 1);
}
