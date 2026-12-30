// Deploy driver replacing the Gradle deploy task: render gateway config,
// generate the launcher catalog, publish static assets to S3, then compose up.
// Usage: node scripts/deploy.mjs [--down | --status | --no-build]
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const catalog = JSON.parse(readFileSync(join(root, 'apps.json'), 'utf8'));
const env = { ...process.env };
const envFile = join(root, 'deploy', '.env');
if (existsSync(envFile)) {
    for (const line of readFileSync(envFile, 'utf8').split('\n')) {
        const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
        if (match && env[match[1]] === undefined) env[match[1]] = match[2].replace(/^["']|["']$/g, '');
    }
}

function toPosix(path) {
    const normalized = path.replace(/\\/g, '/');
    return process.platform === 'win32'
        ? '/mnt/' + normalized.replace(/^([A-Za-z]):/, (_, letter) => letter.toLowerCase())
        : normalized;
}

function run(command, args, extraEnv = {}, cwd = root) {
    let actualCommand = command;
    let actualArgs = args;
    let actualCwd = cwd;
    if (command === 'blood' && process.platform === 'win32') {
        const quoted = args.map((item) => "'" + item.replace(/'/g, "'\\''") + "'").join(' ');
        actualCommand = 'wsl';
        actualArgs = [
            '-d',
            'Ubuntu',
            '--',
            'bash',
            '-lc',
            'export PATH="$HOME/.blood/bin:$PATH"; cd ' + "'" + toPosix(cwd) + "'" + '; blood ' + quoted,
        ];
        actualCwd = root;
    }
    const result = spawnSync(actualCommand, actualArgs, {
        cwd: actualCwd,
        stdio: 'inherit',
        env: { ...env, ...extraEnv },
    });
    if (result.status !== 0) process.exit(result.status ?? 1);
}

function hasTool(name) {
    return (
        spawnSync(
            process.platform === 'win32' ? 'where' : 'command',
            process.platform === 'win32' ? [name] : ['-v', name],
            { stdio: 'ignore' },
        ).status === 0
    );
}

const args = process.argv.slice(2);
const down = args.includes('--down');
const status = args.includes('--status');
const noBuild = args.includes('--no-build');
const confPath = join(root, 'deploy', 'nginx', 'default.conf');

function checkGateway() {
    if (!env.S3_BUCKET) throw new Error('S3_BUCKET is required (set it in deploy/.env)');
    const rendered = existsSync(confPath) ? readFileSync(confPath, 'utf8') : '';
    // The per-app locations, asset-origin server block, and schema-docs
    // location were rendered by the old Gradle deploy task and depend on
    // S3/ASSETS_HOST/TLS. Never overwrite a working config with an empty
    // rendering; stop with a clear error when it is missing.
    if (!rendered.includes('location ^~ /') || !rendered.includes('/assets/')) {
        throw new Error(
            'deploy/nginx/default.conf is missing app locations or asset routes. ' +
                'Restore it from the last deploy before running node scripts/deploy.mjs.',
        );
    }
    const launcher = [{ id: 'gateway', label: 'Gateway', path: '/' }];
    for (const app of catalog.apps) {
        if (!app.label) continue;
        launcher.push({ id: app.id, label: app.label, path: app.gatewayPath || app.basePath });
    }
    mkdirSync(join(root, 'deploy', 'hello'), { recursive: true });
    writeFileSync(join(root, 'deploy', 'hello', 'apps.json'), JSON.stringify(launcher, null, 4) + '\n');
}

// Map npm package names to workspace directories (apps.json stores names, not paths).
const packageDirs = new Map();
const manifestRoot = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
for (const pattern of manifestRoot.workspaces) {
    const parent = pattern.endsWith('/*') ? pattern.slice(0, -2) : pattern;
    const dirs = pattern.endsWith('/*')
        ? readdirSync(join(root, parent)).map((entry) => join(parent, entry))
        : [parent];
    for (const dir of dirs) {
        const manifestPath = join(root, dir, 'package.json');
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
        const candidate = join(root, dir, 'dist', 'index.html');
        if (existsSync(candidate)) return join(root, dir, 'dist');
    }
    return null;
}

function publishAssets() {
    if (!env.S3_BUCKET) throw new Error('S3_BUCKET is required');
    const bucket = env.S3_BUCKET;
    const endpoint = env.S3_ENDPOINT || '';
    const prefix = (env.S3_PREFIX || '').replace(/^\/+|\/+$/g, '');
    const useMc = endpoint && env.S3_ACCESS_KEY && env.S3_SECRET_KEY && !hasTool('aws');
    if (!useMc && !hasTool('aws')) {
        throw new Error(
            'no S3 publish tool on PATH: install the AWS CLI (`aws`) or set S3_ENDPOINT + S3_ACCESS_KEY/S3_SECRET_KEY for `mc`',
        );
    }
    if (useMc) {
        const scheme = /^https?:\/\//.test(endpoint) ? endpoint.match(/^https?:/)[0] + '//' : 'https://';
        const hostEnv = {
            MC_HOST_workbench:
                scheme + env.S3_ACCESS_KEY + ':' + env.S3_SECRET_KEY + '@' + endpoint.replace(/^https?:\/\//, ''),
        };
        run('mc', ['mb', '--ignore-existing', 'workbench/' + bucket], hostEnv);
        for (const app of catalog.apps) {
            const dist = distDirOf(app);
            if (!dist || !app.basePath) continue;
            const key = (prefix ? prefix + '/' : '') + app.basePath.replace(/^\/+|\/+$/g, '');
            run('mc', ['mirror', '--overwrite', '--remove', dist, 'workbench/' + bucket + '/' + key], hostEnv);
        }
    } else {
        const awsArgs = endpoint ? ['--endpoint-url', endpoint] : [];
        const mb = spawnSync('aws', ['s3', 'mb', 's3://' + bucket, ...awsArgs], { cwd: root, stdio: 'ignore' });
        if (mb.status !== 0) {
            // mb fails when the bucket already exists; the sync below proceeds.
        }
        for (const app of catalog.apps) {
            const dist = distDirOf(app);
            if (!dist || !app.basePath) continue;
            const key = (prefix ? prefix + '/' : '') + app.basePath.replace(/^\/+|\/+$/g, '');
            run('aws', ['s3', 'sync', dist, 's3://' + bucket + '/' + key, '--delete', ...awsArgs]);
        }
    }
}

const bloodOnly = args.includes('--build-blood');
const wantWasm = args.includes('--wasm') || args.includes('--wasi');
// Packages whose WASI link fails under Blood 0.0.26 (__wasi_clock_time_get).
const WASI_UNSUPPORTED = new Set([
    'user/api-blood',
    'silo/api-blood',
    'eightball/api-blood',
    'sloan/api-blood',
    'https-proxy',
]);
const BLOOD_PACKAGES = [
    'user/api-blood',
    'silo/api-blood',
    'eightball/api-blood',
    'sloan/api-blood',
    'fitness/api-blood',
    'calendar-sync/api-blood',
    'radio-station/api-blood',
    'times-up/api-blood',
    'times-up/jobs-blood',
    'https-proxy',
];

/** Native output paths from apps.json (what the Dockerfiles copy). */
const nativeOutputs = new Map(
    Object.values(catalog.nativeBinaries).map((out) => [out.substring(0, out.indexOf('/build/')), out]),
);
nativeOutputs.set('apps/https-proxy', 'apps/https-proxy/build/https-proxy');

/** Build native Blood binaries for every package; WASI .wasm is opt-in. */
function buildBlood() {
    for (const pkg of BLOOD_PACKAGES) {
        const dir = join(root, 'apps', pkg);
        const nativeOut = nativeOutputs.get('apps/' + pkg);
        if (nativeOut) {
            const outName = nativeOut.substring(nativeOut.lastIndexOf('/') + 1);
            run('blood', ['build', '-o', 'build/' + outName], {}, dir);
        }
        if (wantWasm && !WASI_UNSUPPORTED.has(pkg)) {
            const name =
                readFileSync(join(dir, 'package.blood'), 'utf8').match(/^\s*name:\s*"([^"]+)"/m)?.[1] ||
                pkg.split('/').pop();
            run('blood', ['build', '--target', 'wasm32-wasip1', '--release', '-o', 'build/' + name + '.wasm'], {}, dir);
        }
    }
}

/** Build every JS workspace with a build script, baking each app's APP_BASE_PATH. */
function buildJs() {
    const appByWorkspace = new Map();
    for (const app of catalog.apps) {
        for (const name of app.workspaces || []) {
            // An app's own workspace is the last one in its list; earlier ones are shared libs.
            appByWorkspace.set(name, app);
        }
    }
    for (const [name, dir] of packageDirs) {
        const manifest = JSON.parse(readFileSync(join(root, dir, 'package.json'), 'utf8'));
        if (!manifest.scripts?.build) continue;
        const app = appByWorkspace.get(name);
        run('bun', ['run', '--filter', name, 'build'], {
            APP_BASE_PATH: app?.basePath || '',
        });
    }
}

if (bloodOnly) {
    buildBlood();
    process.exit(0);
}

if (!down && !status) {
    checkGateway();
    if (!noBuild) {
        buildBlood();
        buildJs();
    }
    publishAssets();
}

run('docker', [
    'compose',
    '-f',
    'deploy/docker-compose.yml',
    ...(down ? ['down'] : status ? ['ps'] : ['up', '-d', '--build']),
]);
