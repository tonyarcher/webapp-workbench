// Changed-only build driver replacing the Gradle build (Blood native + WASI, JS workspaces).
// Usage: node scripts/build.mjs [--all] [--check]
//   default: rebuild only artifacts whose inputs changed vs HEAD
//   --all:   build every artifact (fresh checkout or CI)
//   --check: blood check/lint/test at the workspace root
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const appsDir = join(root, 'apps');
const isWindows = process.platform === 'win32';
const all = process.argv.includes('--all');
const checkOnly = process.argv.includes('--check');

function git(args) {
    return spawnSync('git', args, { cwd: root, encoding: 'utf8' }).stdout.split('\n').filter(Boolean);
}

function run(command, args, cwd = root, env = process.env) {
    const result = spawnSync(command, args, { cwd, stdio: 'inherit', env });
    if (result.status !== 0) process.exit(result.status ?? 1);
}

function toPosix(path) {
    const normalized = path.replace(/\\/g, '/');
    if (!isWindows) return normalized;
    return '/mnt/' + normalized.replace(/^([A-Za-z]):/, (_, letter) => letter.toLowerCase());
}

function blood(script, cwd) {
    if (isWindows) {
        const wslCwd = toPosix(cwd);
        const quoted = script.replace(/'/g, "'\\''");
        run(
            'wsl',
            [
                '-d',
                'Ubuntu',
                '--',
                'bash',
                '-lc',
                'export PATH=$HOME/.blood/bin:$PATH; cd ' + "'" + wslCwd + "'" + '; ' + quoted,
            ],
            root,
        );
    } else {
        run('bash', ['-lc', 'export PATH="$HOME/.blood/bin:$PATH"; ' + script], cwd);
    }
}

function changedPaths() {
    const tracked = git(['diff', '--name-only', 'HEAD']);
    const untracked = git(['ls-files', '--others', '--exclude-standard']);
    return new Set([...tracked, ...untracked].map((p) => p.replace(/\\/g, '/')));
}

function packageName(dir) {
    const match = readFileSync(join(dir, 'package.blood'), 'utf8').match(/^\s*name:\s*"([^"]+)"/m);
    return match ? match[1] : dir.split('/').pop();
}

function under(path, dir) {
    return path === dir || path.startsWith(dir + '/');
}

/** True when any source file in dir is newer than target. */
function hasNewerSource(dir, target) {
    const targetMtime = statSync(target).mtimeMs;
    const stack = [dir];
    while (stack.length) {
        const current = stack.pop();
        for (const entry of readdirSync(current, { withFileTypes: true })) {
            if (entry.name === 'dist' || entry.name === 'node_modules' || entry.name === '.git') continue;
            const full = join(current, entry.name);
            if (entry.isDirectory()) stack.push(full);
            else if (statSync(full).mtimeMs > targetMtime) return true;
        }
    }
    return false;
}

// Packages that fail WASI linking under Blood 0.0.26 (undefined __wasi_clock_time_get).
// Their native binaries still build and are what the Dockerfiles copy.
const WASI_UNSUPPORTED = new Set([
    'apps/user/api-blood',
    'apps/silo/api-blood',
    'apps/eightball/api-blood',
    'apps/sloan/api-blood',
]);

const appsCatalog = JSON.parse(readFileSync(join(root, 'apps.json'), 'utf8'));
const changed = changedPaths();
const sharedInputs = ['apps/workspace.blood', 'apps/blood-api-lib', 'apps/blood-crypto', 'apps/https-proxy'];
const sharedChanged = sharedInputs.some((p) => [...changed].some((c) => under(c, p)));

/** Build native binaries required by the compose Dockerfiles. */
function buildNative() {
    const binaries = Object.entries(appsCatalog.nativeBinaries).map(([service, out]) => ({ service, out }));
    binaries.push({ service: 'https-proxy', out: 'apps/https-proxy/build/https-proxy' });
    for (const { service, out } of binaries) {
        const pkgDir = out.substring(0, out.indexOf('/build/'));
        const pkgChanged = [...changed].some((c) => under(c, pkgDir));
        if (!all && existsSync(join(root, out)) && !pkgChanged && !sharedChanged) {
            console.log('keep native: ' + out);
            continue;
        }
        console.log('build native: ' + service);
        const outName = out.substring(out.lastIndexOf('/') + 1);
        blood('blood check && blood lint && blood build -o build/' + outName, join(root, pkgDir));
    }
}

/** Build WASI preview1 artifacts for packages toolchain 0.0.26 supports. */
function buildWasm() {
    for (const app of readdirSync(appsDir)) {
        if (!statSync(join(appsDir, app)).isDirectory()) continue;
        for (const entry of readdirSync(join(appsDir, app))) {
            const pkg = 'apps/' + app + '/' + entry;
            if (!entry.endsWith('-blood') || !existsSync(join(root, pkg, 'package.blood'))) continue;
            const name = packageName(join(root, pkg));
            const out = pkg + '/build/' + name + '.wasm';
            if (WASI_UNSUPPORTED.has(pkg)) continue;
            const pkgChanged = [...changed].some((c) => under(c, pkg));
            if (!all && existsSync(join(root, out)) && !pkgChanged && !sharedChanged) {
                console.log('keep wasm: ' + out);
                continue;
            }
            console.log('build wasm: ' + pkg);
            blood(
                'blood check && blood lint && blood build --target wasm32-wasip1 --release -o build/' + name + '.wasm',
                join(root, pkg),
            );
        }
    }
}

/** Build JS workspaces whose dist/ is missing or older than their sources. */
function buildJs() {
    const manifestRoot = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
    const workspaces = manifestRoot.workspaces.flatMap((pattern) => {
        if (!pattern.endsWith('/*')) return [pattern];
        const parent = pattern.slice(0, -2);
        return readdirSync(join(root, parent))
            .filter((entry) => existsSync(join(root, parent, entry, 'package.json')))
            .map((entry) => parent + '/' + entry);
    });
    for (const ws of workspaces) {
        const manifest = JSON.parse(readFileSync(join(root, ws, 'package.json'), 'utf8'));
        if (!manifest.scripts?.build) continue;
        const distDir = join(root, ws, 'dist');
        const distEntries = existsSync(distDir) ? readdirSync(distDir) : [];
        const builtMarker = existsSync(join(distDir, 'index.html'))
            ? join(distDir, 'index.html')
            : distEntries.length > 0
              ? join(distDir, distEntries[0])
              : null;
        // A buildable workspace with no dist/ must be built (fresh checkout).
        // Source-only workspaces have no dist/ AND a no-op build: skip them.
        const hasBuildOutput = readFileSync(join(root, ws, 'package.json'), 'utf8').includes('vite');
        if (!all && builtMarker !== null && !hasNewerSource(join(root, ws), builtMarker)) continue;
        if (!all && builtMarker === null && !hasBuildOutput) continue;
        console.log('build js: ' + ws);
        const app = appsCatalog.apps.find((entry) => entry.workspaces?.includes(manifest.name));
        const basePath = app?.basePath || '';
        run('bun', ['run', '--filter', manifest.name, 'build'], root, {
            ...process.env,
            APP_BASE_PATH: basePath,
        });
    }
}

if (checkOnly) {
    blood('blood check && blood lint && blood test', appsDir);
    process.exit(0);
}

buildNative();
buildWasm();
buildJs();
