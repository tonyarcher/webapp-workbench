// SeaweedFS IAM seeding and static asset publishing to S3.
import { spawnSync } from 'node:child_process';

const STORE_CONTAINER = 'deploy-seaweedfs-1';
const AWS_CLI_MAX_ATTEMPTS = 1;
const ERROR_SNIPPET_CHARS = 1000;
const TUNNEL_READY_ATTEMPTS = 12;
const TUNNEL_READY_INTERVAL_MS = 2000;
const ATOMIC_WAIT_BYTES = 4;

export function createStore(ctx, shell, distDirOf) {
    /** Seed SeaweedFS IAM and wait for its S3 gateway over a tunneled DOCKER_HOST. */
    function seedAndWaitForStoreInTunnel() {
        const dockerExec = (args, input) =>
            spawnSync('docker', ['exec', ...(input === undefined ? [] : ['-i']), STORE_CONTAINER, ...args], {
                cwd: ctx.root,
                encoding: 'utf8',
                env: ctx.env,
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
        const restarted = spawnSync('docker', ['restart', STORE_CONTAINER], {
            cwd: ctx.root,
            encoding: 'utf8',
            env: ctx.env,
        });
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
    // ready, using the same engine host mechanism as compose.
    function seedAndWaitForStoreInEngine(engineIsRemote) {
        // Git Bash docker ignores DOCKER_HOST, so drive the tunneled engine
        // directly from Node instead of through bash -lc.
        if (ctx.env.DOCKER_HOST && !engineIsRemote) {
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
    if docker exec '${STORE_CONTAINER}' nc -w 3 127.0.0.1 8333 < /dev/null | grep -q "HTTP/"; then exit 0; fi
    sleep 2
done
echo "SeaweedFS S3 gateway did not become ready" >&2
exit 1`;
        const result = engineIsRemote
            ? shell.engineShell(script)
            : spawnSync('bash', ['-lc', script], { cwd: ctx.root, encoding: 'utf8', env: ctx.env });
        if (result.status !== 0) {
            throw new Error(
                'failed to seed or reach SeaweedFS: ' +
                    (result.stderr || result.stdout || '').slice(-ERROR_SNIPPET_CHARS),
            );
        }
    }

    function publishAssets(engineIsRemote) {
        if (!ctx.env.S3_BUCKET) throw new Error('S3_BUCKET is required');
        const bucket = ctx.env.S3_BUCKET;
        const endpoint = ctx.env.S3_ENDPOINT || '';
        const prefix = (ctx.env.S3_PREFIX || '').replace(/^\/+|\/+$/g, '');
        const directAws = shell.hasTool('aws');
        const useMc = endpoint && ctx.env.S3_ACCESS_KEY && ctx.env.S3_SECRET_KEY && !directAws;
        if (!useMc && !directAws) {
            throw new Error(
                'no S3 publish tool on PATH: install the AWS CLI (`aws`) or set S3_ENDPOINT + S3_ACCESS_KEY/S3_SECRET_KEY for `mc`',
            );
        }
        const appKeys = [];
        for (const app of ctx.catalog.apps) {
            const dist = distDirOf(app);
            if (!dist || !app.basePath) continue;
            const key = (prefix ? prefix + '/' : '') + app.basePath.replace(/^\/+|\/+$/g, '');
            const nativeDist = engineIsRemote ? ctx.engineRoot + dist.slice(ctx.root.length).replace(/\\/g, '/') : dist;
            appKeys.push({ dist: nativeDist, key });
        }
        if (useMc && engineIsRemote) {
            throw new Error(
                'mc fallback cannot reach the engine loopback port on Windows; install the AWS CLI on PATH',
            );
        }
        const awsArgs = endpoint ? ['--endpoint-url', endpoint] : [];
        const awsEnv = {
            ...ctx.env,
            AWS_DEFAULT_REGION: ctx.env.S3_REGION || 'us-east-1',
            AWS_MAX_ATTEMPTS: String(AWS_CLI_MAX_ATTEMPTS),
        };
        if (useMc) {
            const scheme = /^https?:\/\//.test(endpoint) ? endpoint.match(/^https?:/)[0] + '//' : 'https://';
            const hostEnv = {
                MC_HOST_workbench:
                    scheme +
                    ctx.env.S3_ACCESS_KEY +
                    ':' +
                    ctx.env.S3_SECRET_KEY +
                    '@' +
                    endpoint.replace(/^https?:\/\//, ''),
            };
            shell.run('mc', ['mb', '--ignore-existing', 'workbench/' + bucket], hostEnv);
            for (const entry of appKeys) {
                shell.run(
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
                quotedArgs.push(shell.shQuote(awsArgs[i]), shell.shQuote(awsArgs[i + 1]));
            }
            const endpointSuffix = quotedArgs.length ? ' ' + quotedArgs.join(' ') : '';
            const lines = [
                'set -euo pipefail',
                `'${awsInEngine}' s3 mb ${shell.shQuote('s3://' + bucket)}${endpointSuffix} >/dev/null 2>&1 || true`,
            ];
            for (const entry of appKeys) {
                lines.push(
                    `'${awsInEngine}' s3 sync ${shell.shQuote(entry.dist)} ${shell.shQuote('s3://' + bucket + '/' + entry.key)} --delete${endpointSuffix}`,
                );
            }
            const result = shell.engineShell(lines.join('\n'), true, awsEnv);
            if (result.status !== 0) process.exit(result.status ?? 1);
            return;
        }
        void shell.output('aws', ['s3', 'mb', 's3://' + bucket, ...awsArgs], awsEnv);
        for (const entry of appKeys) {
            const sync = shell.output(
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

    return { seedAndWaitForStoreInEngine, publishAssets };
}
