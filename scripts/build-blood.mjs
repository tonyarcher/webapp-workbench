// Host Blood build driver: native binaries by default, --wasm for WASI preview1.
// Package list derives from apps.json.nativeBinaries (the deployable Blood packages).
// Usage: bun scripts/build-blood.mjs [--wasm]
// Replaces build.blood because blood run build.blood fails with std.sys.IoError
// under Blood 0.0.30 when spawning child compilers from a script context.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const catalog = JSON.parse(readFileSync(join(root, 'apps.json'), 'utf8'));
const wasm = process.argv.includes('--wasm');

// Blood 0.0.30's wasm32-wasip1 target does not link syscalls (modules import
// only proc_exit and exit 1), so these packages are opt-in artifacts only.
const wasiBlocked = new Set([
    'apps/user/api-blood',
    'apps/silo/api-blood',
    'apps/eightball/api-blood',
    'apps/sloan/api-blood',
    'apps/https-proxy',
]);

for (const [service, relPath] of Object.entries(catalog.nativeBinaries)) {
    const idx = relPath.indexOf('/build/');
    const pkgDir = idx >= 0 ? relPath.slice(0, idx) : relPath;
    const nativeName = relPath.slice(relPath.lastIndexOf('/') + 1);
    if (wasm && wasiBlocked.has(pkgDir)) continue;
    const packageText = readFileSync(join(root, pkgDir, 'package.blood'), 'utf8');
    const nameMatch = packageText.match(/^\s*name:\s*"([^"]+)"/m);
    if (!nameMatch) throw new Error('no package name in ' + pkgDir + '/package.blood');
    const out = wasm ? `build/${nameMatch[1]}.wasm` : `build/${nativeName}`;
    const args = ['build'];
    if (wasm) args.push('--target', 'wasm32-wasip1', '--release');
    args.push('-o', out);
    const result = spawnSync('blood', args, { cwd: join(root, pkgDir), stdio: 'inherit' });
    if (result.error) throw new Error('blood build failed for ' + service + ': ' + result.error.message);
    if (result.status !== 0) process.exit(result.status ?? 1);
    console.log(`built: ${join(pkgDir, out)}`);
}
