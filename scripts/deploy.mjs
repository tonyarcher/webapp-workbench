// Deploy driver: render gateway config, publish static assets to S3, then compose up.
// Usage: bun scripts/deploy.mjs [--down | --status]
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

// Seed the local SeaweedFS IAM identity and wait until its S3 gateway is
// ready. Uses the same engine host mechanism as compose, before any publish.
function seedAndWaitForStoreInEngine(engineIsRemote) {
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

// Each plugin is a database (or service) that the stack owns but that has no
// Blood migration directory. Add a plugin here to include it in schema docs
// without touching the discovery logic.
// Each plugin is a database (or service) that the stack owns but that has no
// Blood migration directory. Add a plugin here to include it in schema docs
// without touching the discovery logic.
const SCHEMA_DOC_PLUGINS = {
    forgejo: { dsn: 'postgres', dbName: 'forgejo', label: 'Forgejo git/wiki' },
    lemmy: { dsn: 'postgres', dbName: 'lemmy', label: 'Lemmy' },
};

function discoverSchemaDatabases() {
    // Fall back to the explicit env override first.
    const override = (env.SCHEMA_DOCS_DATABASES || '').trim();
    if (override)
        return override
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean);

    // Otherwise discover from the Blood migration directories, which are the
    // source of truth for which databases the stack owns.
    const dbs = new Set();
    function walk(dir) {
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
            const full = join(dir, entry.name);
            if (entry.isDirectory()) walk(full);
            else if (entry.name.startsWith('V1__') || entry.name.endsWith('__schema.sql')) {
                // First migration file in each db/migration dir names the owner.
                const parent = path.basename(path.dirname(full));
                if (parent === 'migration') {
                    const apiDir = path.basename(path.dirname(path.dirname(path.dirname(full))));
                    const dbName = apiDir.replace(/-api$/, '').replace(/-/g, '_');
                    dbs.add(dbName);
                }
            }
        }
    }
    walk(join(root, 'apps'));
    for (const plugin of Object.keys(SCHEMA_DOC_PLUGINS)) {
        dbs.add(plugin);
    }
    return [...dbs];
}

function generateSchemaDocs() {
    if (env.SCHEMA_DOCS_AUTO === '0') return;
    if (!hasTool('tbls')) return;
    const databases = (env.SCHEMA_DOCS_DATABASES || 'times_up,stock,calendar,radio,silo,fitness,users,forgejo')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    const outDir = join(root, 'deploy', 'schema-docs-out');
    mkdirSync(outDir, { recursive: true });
    for (const db of databases) {
        const result = spawnSync(
            'tbls',
            ['doc', '--dsn', postgresDsn(db), '--format', 'html', '--output', join(outDir, db)],
            { cwd: root, stdio: 'inherit', env },
        );
        if (result.error) throw new Error('tbls: ' + result.error.message);
        if (result.status !== 0) process.exit(result.status ?? 1);
    }
}

if (import.meta.main) {
    const engineIsRemote = process.platform === 'win32' && !env.DOCKER_HOST && !dockerAvailable();
    const composeAction = down ? 'down' : status ? 'ps' : 'up -d --build';
    if (!down && !status) {
        checkGateway();
        generateSchemaDocs();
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
