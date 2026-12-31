// Deploy driver: render gateway config, publish static assets to S3, then compose up.
// Usage: bun scripts/deploy.mjs [--down | --status]
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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

const STORE_CONTAINER = 'deploy-seaweedfs-1';
const AWS_CLI_MAX_ATTEMPTS = 1;
const ERROR_SNIPPET_CHARS = 1000;
const ENGINE_DISTRO = 'Ubuntu';

/** Single-quote a POSIX shell argument so credentials and paths with quotes survive. */
function shQuote(value) {
    return "'" + value.replace(/'/g, "'\\''") + "'";
}

function output(command, args, extraEnv = {}) {
    return spawnSync(command, args, {
        cwd: root,
        encoding: 'utf8',
        env: { ...env, ...extraEnv },
    });
}

function run(command, args, extraEnv = {}) {
    const result = spawnSync(command, args, { cwd: root, stdio: 'inherit', env: { ...env, ...extraEnv } });
    if (result.error) throw new Error(`${command}: ${result.error.message}`);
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
const confPath = join(root, 'deploy', 'nginx', 'default.conf');

// On Windows the Docker Engine runs inside a Linux VM, where published ports
// bind to that VM's loopback rather than Windows loopback. Run compose and the
// S3 publish on the engine host so the AWS CLI reaches the store locally.
const engineRoot = root.replace(/\\/g, '/').replace(/^([A-Za-z]):/, (_, drive) => '/mnt/' + drive.toLowerCase());
function engineShell(script, inherit = false, extraEnv = {}) {
    const encoded = Buffer.from(script, 'utf8').toString('base64');
    const command = `echo ${encoded} | base64 -d | bash`;
    const spawnEnv = { ...env, ...extraEnv };
    if (inherit)
        return spawnSync('wsl', ['-d', ENGINE_DISTRO, '--', 'bash', '-lc', command], {
            cwd: root,
            stdio: 'inherit',
            env: spawnEnv,
        });
    return spawnSync('wsl', ['-d', ENGINE_DISTRO, '--', 'bash', '-lc', command], {
        cwd: root,
        encoding: 'utf8',
        env: spawnEnv,
    });
}

function dockerAvailable() {
    return output('docker', ['info', '--format', '{{.ServerVersion}}']).status === 0;
}

function composeInEngine(composeAction) {
    const result = engineShell(
        `cd '${engineRoot}' && docker compose -f deploy/docker-compose.yml ${composeAction}`,
        true,
    );
    if (result.error) throw new Error('engine host: ' + result.error.message);
    if (result.status !== 0) process.exit(result.status ?? 1);
}

function checkGateway() {
    if (!env.S3_BUCKET) throw new Error('S3_BUCKET is required (set it in deploy/.env)');
    const rendered = existsSync(confPath) ? readFileSync(confPath, 'utf8') : '';
    // Exact-location aliases ending in /index.html make nginx's default
    // `index index.html` append a second index.html (500 on app roots), while
    // directory aliases make nginx look under its default root (404). Serve the
    // baked document directly with try_files instead.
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
        );
    if (normalized !== rendered) writeFileSync(confPath, normalized);
    // The per-app locations, asset-origin server block, and schema-docs
    // location are rendered by the gateway task and depend on
    // (schema-docs generation now runs via tbls in generateSchemaDocs)
    // S3/ASSETS_HOST/TLS. Never overwrite a working config with an empty
    // rendering; stop with a clear error when it is missing.
    if (!rendered.includes('location ^~ /') || !rendered.includes('/assets/')) {
        throw new Error(
            'deploy/nginx/default.conf is missing app locations or asset routes. ' +
                'Restore it from the last deploy before running bun scripts/deploy.mjs.',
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

const TUNNEL_READY_ATTEMPTS = 12;
const TUNNEL_READY_INTERVAL_MS = 2000;
const ATOMIC_WAIT_BYTES = 4;

/** Seed SeaweedFS IAM and wait for its S3 gateway over a tunneled DOCKER_HOST. */
function seedAndWaitForStoreInTunnel() {
    const dockerExec = (args, input) =>
        spawnSync('docker', ['exec', ...(input === undefined ? [] : ['-i']), STORE_CONTAINER, ...args], {
            cwd: root,
            encoding: 'utf8',
            env,
            ...(input === undefined ? {} : { input }),
        });
    const waitUntil = (check, label) => {
        for (let attempt = 0; attempt < TUNNEL_READY_ATTEMPTS; attempt++) {
            if (check()) return;
            Atomics.wait(new Int32Array(new SharedArrayBuffer(ATOMIC_WAIT_BYTES)), 0, 0, TUNNEL_READY_INTERVAL_MS);
        }
        throw new Error(label);
    };
    waitUntil(() => dockerExec(['test', '-f', '/tmp/seaweedfs-s3.json']).status === 0, 'SeaweedFS config missing');
    const iam = dockerExec(
        ['weed', 'shell', '-master=127.0.0.1:9333', '-filer=127.0.0.1:8888'],
        's3.iam.import -file /tmp/seaweedfs-s3.json -apply\n',
    );
    if (iam.status !== 0) {
        throw new Error(
            'failed to import SeaweedFS IAM: ' + (iam.stderr || iam.stdout || '').slice(-ERROR_SNIPPET_CHARS),
        );
    }
    const restarted = spawnSync('docker', ['restart', STORE_CONTAINER], { cwd: root, encoding: 'utf8', env });
    if (restarted.status !== 0) throw new Error('failed to restart SeaweedFS');
    waitUntil(
        () =>
            (dockerExec(['nc', '-w', '3', '127.0.0.1', '8333'], 'GET / HTTP/1.0\r\n\r\n').stdout || '').includes(
                'HTTP/',
            ),
        'SeaweedFS S3 gateway did not become ready',
    );
}

// Seed the local SeaweedFS IAM identity and wait until its S3 gateway is
// ready. Uses the same engine host mechanism as compose, before any publish.
function seedAndWaitForStoreInEngine(engineIsRemote) {
    // Git Bash docker ignores DOCKER_HOST, so drive the tunneled engine
    // directly from Node instead of through bash -lc.
    if (env.DOCKER_HOST && !engineIsRemote) {
        seedAndWaitForStoreInTunnel();
        return;
    }
    const script = `set -euo pipefail
for i in 1 2 3 4 5 6 7 8 9 10 11 12; do
    if docker exec '${STORE_CONTAINER}' test -f /tmp/seaweedfs-s3.json; then break; fi
    sleep 2
done
docker exec '${STORE_CONTAINER}' test -f /tmp/seaweedfs-s3.json
docker exec -i '${STORE_CONTAINER}' weed shell -master=127.0.0.1:9333 -filer=127.0.0.1:8888 << 'EOF'
s3.iam.import -file /tmp/seaweedfs-s3.json -apply
EOF
docker restart '${STORE_CONTAINER}' >/dev/null
for i in 1 2 3 4 5 6 7 8 9 10 11 12; do
    if printf "GET / HTTP/1.0\r\n\r\n" | nc -w 3 127.0.0.1 8333 | grep -q "HTTP/"; then exit 0; fi
    sleep 2
done
echo "SeaweedFS S3 gateway did not become ready" >&2
exit 1`;
    // Poll the S3 gateway inside the container so it works for both local and
    // tunneled DOCKER_HOST engines without needing a host port binding.
    const readyScript = script.replace(
        `printf "GET / HTTP/1.0\r\n\r\n" | nc -w 3 127.0.0.1 8333 | grep -q "HTTP/"`,
        `docker exec '${STORE_CONTAINER}' nc -w 3 127.0.0.1 8333 < /dev/null | grep -q "HTTP/"`,
    );
    const result = engineIsRemote
        ? engineShell(readyScript)
        : spawnSync('bash', ['-lc', readyScript], { cwd: root, encoding: 'utf8', env });
    if (result.status !== 0) {
        throw new Error(
            'failed to seed or reach SeaweedFS: ' + (result.stderr || result.stdout || '').slice(-ERROR_SNIPPET_CHARS),
        );
    }
}

function publishAssets(engineIsRemote) {
    if (!env.S3_BUCKET) throw new Error('S3_BUCKET is required');
    const bucket = env.S3_BUCKET;
    const endpoint = env.S3_ENDPOINT || '';
    const prefix = (env.S3_PREFIX || '').replace(/^\/+|\/+$/g, '');
    const directAws = hasTool('aws');
    const useMc = endpoint && env.S3_ACCESS_KEY && env.S3_SECRET_KEY && !directAws;
    if (!useMc && !directAws) {
        throw new Error(
            'no S3 publish tool on PATH: install the AWS CLI (`aws`) or set S3_ENDPOINT + S3_ACCESS_KEY/S3_SECRET_KEY for `mc`',
        );
    }
    const appKeys = [];
    for (const app of catalog.apps) {
        const dist = distDirOf(app);
        if (!dist || !app.basePath) continue;
        const key = (prefix ? prefix + '/' : '') + app.basePath.replace(/^\/+|\/+$/g, '');
        const nativeDist = engineIsRemote
            ? dist.replace(/\\/g, '/').replace(/^([A-Za-z]):/, (_, drive) => '/mnt/' + drive.toLowerCase())
            : dist;
        appKeys.push({ dist: nativeDist, key });
    }
    if (useMc && engineIsRemote) {
        throw new Error('mc fallback cannot reach the engine loopback port on Windows; install the AWS CLI on PATH');
    }
    const awsArgs = endpoint ? ['--endpoint-url', endpoint] : [];
    const awsEnv = {
        ...env,
        AWS_DEFAULT_REGION: env.S3_REGION || 'us-east-1',
        AWS_MAX_ATTEMPTS: String(AWS_CLI_MAX_ATTEMPTS),
    };
    if (useMc) {
        const scheme = /^https?:\/\//.test(endpoint) ? endpoint.match(/^https?:/)[0] + '//' : 'https://';
        const hostEnv = {
            MC_HOST_workbench:
                scheme + env.S3_ACCESS_KEY + ':' + env.S3_SECRET_KEY + '@' + endpoint.replace(/^https?:\/\//, ''),
        };
        run('mc', ['mb', '--ignore-existing', 'workbench/' + bucket], hostEnv);
        for (const entry of appKeys) {
            run(
                'mc',
                ['mirror', '--overwrite', '--remove', entry.dist, 'workbench/' + bucket + '/' + entry.key],
                hostEnv,
            );
        }
        return;
    }
    if (engineIsRemote) {
        const awsPath = spawnSync('where', ['aws'], { encoding: 'utf8' }).stdout.split('\n')[0]?.trim();
        if (!awsPath) throw new Error('aws CLI not found on Windows PATH');
        const awsInEngine = awsPath
            .replace(/\\/g, '/')
            .replace(/^([A-Za-z]):/, (_, drive) => '/mnt/' + drive.toLowerCase());
        const quotedArgs = [];
        for (let i = 0; i < awsArgs.length; i += 2) {
            quotedArgs.push(shQuote(awsArgs[i]), shQuote(awsArgs[i + 1]));
        }
        const endpointSuffix = quotedArgs.length ? ' ' + quotedArgs.join(' ') : '';
        const lines = [
            'set -euo pipefail',
            `'${awsInEngine}' s3 mb ${shQuote('s3://' + bucket)}${endpointSuffix} >/dev/null 2>&1 || true`,
        ];
        for (const entry of appKeys) {
            lines.push(
                `'${awsInEngine}' s3 sync ${shQuote(entry.dist)} ${shQuote('s3://' + bucket + '/' + entry.key)} --delete${endpointSuffix}`,
            );
        }
        const result = engineShell(lines.join('\n'), true, awsEnv);
        if (result.status !== 0) process.exit(result.status ?? 1);
        return;
    }
    const mb = output('aws', ['s3', 'mb', 's3://' + bucket, ...awsArgs], awsEnv);
    void mb;
    for (const entry of appKeys) {
        const sync = output(
            'aws',
            ['s3', 'sync', entry.dist, 's3://' + bucket + '/' + entry.key, '--delete', ...awsArgs],
            awsEnv,
        );
        if (sync.status !== 0) {
            throw new Error(
                'S3 publish failed: ' + (sync.stderr || sync.stdout || '').slice(-ERROR_SNIPPET_CHARS).trim(),
            );
        }
        process.stdout.write(sync.stdout || '');
    }
}

function postgresDsn(db) {
    return (
        'postgres://' +
        (env.POSTGRES_USER || 'rss') +
        ':' +
        (env.POSTGRES_PASSWORD || 'rss') +
        '@' +
        (env.POSTGRES_HOST || '127.0.0.1') +
        ':' +
        (env.POSTGRES_HOST_PORT || '15432') +
        '/' +
        db +
        '?sslmode=disable'
    );
}

// Plugin list: one JSON entry per database (or service) that the stack owns
// but that has no Blood migration directory. Keep this file free of hardcoded
// DB names by loading it from deploy/schema-docs-plugins.json when present.
const SCHEMA_DOC_PLUGINS = (() => {
    const pluginFile = join(root, 'deploy', 'schema-docs-plugins.json');
    if (existsSync(pluginFile)) {
        return JSON.parse(readFileSync(pluginFile, 'utf8'));
    }
    return {};
})();

function generateSchemaDocs(engineIsRemote) {
    if (env.SCHEMA_DOCS_AUTO === '0') return;
    if (!hasTool('tbls')) return;
    // The WSL engine publishes Postgres on its own loopback, which a Windows
    // tbls.exe cannot reach even when launched from inside WSL (Windows binaries
    // use the Windows network stack). Skip docs regeneration on that engine path.
    if (engineIsRemote) {
        console.log('Schema docs skipped: WSL engine loopback is not reachable from Windows tbls.');
        return;
    }
    const defaultDatabases = 'times_up,stock,calendar,radio,silo,fitness,users,forgejo';
    const pluginDatabases = Object.keys(SCHEMA_DOC_PLUGINS);
    const source = (env.SCHEMA_DOCS_DATABASES || [defaultDatabases, ...pluginDatabases].join(',')).trim();
    const databases = [
        ...new Set(
            source
                .split(',')
                .map((s) => s.trim())
                .filter(Boolean),
        ),
    ];
    const outDir = join(root, 'deploy', 'schema-docs-out');
    mkdirSync(outDir, { recursive: true });
    for (const db of databases) {
        const result = spawnSync('tbls', ['doc', postgresDsn(db), join(outDir, db), '--force', '--rm-dist'], {
            cwd: root,
            stdio: 'inherit',
            env,
        });
        if (result.error) throw new Error('tbls: ' + result.error.message);
        if (result.status !== 0) process.exit(result.status ?? 1);
    }
}

/** Render the #app-config origins baked into an API-backed app's index.html. */
function renderedAppConfig(app) {
    const publicOrigin = (env.PUBLIC_ORIGIN || '').replace(/\/+$/, '');
    const route = Object.entries(catalog.apiRoutes || {}).find(([, info]) => info.path === `${app.basePath}api/`);
    if (!publicOrigin || !route) return null;
    const [service] = route;
    const override = env[`${service.replace(/-/g, '_').toUpperCase()}_API_BASE`];
    const apiBase = override || `${publicOrigin}${app.basePath}api`;
    const identityBase = (env.OAUTH_PUBLIC_BASE || `${publicOrigin}/user-api`).replace(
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
function stageLocalAssets() {
    const assetsRoot = join(root, 'deploy', 'assets', 'apps');
    for (const app of catalog.apps) {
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
        // The generated service worker precaches root-relative /assets/... paths;
        // prefix them with basePath so the SW cache matches gateway routes.
        const swPath = join(target, 'sw.js');
        if (existsSync(swPath)) {
            const renderedSw = readFileSync(swPath, 'utf8').replace(
                /(")\/(assets\/|manifest\.webmanifest|favicon\.svg|icon-\d+\.png)/g,
                `$1${base}$2`,
            );
            writeFileSync(swPath, renderedSw);
        }
    }
    const docs = join(root, 'deploy', 'schema-docs-out');
    const docsTarget = join(assetsRoot, 'schema-docs');
    if (existsSync(docs)) {
        rmSync(docsTarget, { recursive: true, force: true });
        cpSync(docs, docsTarget, { recursive: true, force: true });
    }
}

if (import.meta.main) {
    const engineIsRemote = process.platform === 'win32' && !env.DOCKER_HOST && !dockerAvailable();
    const composeAction = down ? 'down' : status ? 'ps' : 'up -d --build';
    if (!down && !status) {
        checkGateway();
        generateSchemaDocs(engineIsRemote);
        stageLocalAssets();
    }
    if (engineIsRemote) {
        if (!down && !status) {
            console.log('Docker Engine not on Windows npipe; starting the engine compose stack...');
            composeInEngine('up -d --build');
            seedAndWaitForStoreInEngine(true);
            publishAssets(true);
        } else {
            composeInEngine(composeAction);
        }
    } else if (!down && !status) {
        run('docker', ['compose', '-f', 'deploy/docker-compose.yml', 'up', '-d', '--build']);
        seedAndWaitForStoreInEngine(false);
        publishAssets(false);
    } else {
        run('docker', ['compose', '-f', 'deploy/docker-compose.yml', ...composeAction.split(' ')]);
    }
}
