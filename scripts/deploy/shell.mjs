// Process execution helpers bound to the deploy context.
import { spawnSync } from 'node:child_process';

const ENGINE_DISTRO = 'Ubuntu';

export function createShell(ctx) {
    function shQuote(value) {
        return "'" + value.replace(/'/g, "'\\''") + "'";
    }

    function output(command, args, extraEnv = {}) {
        return spawnSync(command, args, {
            cwd: ctx.root,
            encoding: 'utf8',
            env: { ...ctx.env, ...extraEnv },
        });
    }

    function run(command, args, extraEnv = {}) {
        const result = spawnSync(command, args, { cwd: ctx.root, stdio: 'inherit', env: { ...ctx.env, ...extraEnv } });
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

    // On Windows the Docker Engine runs inside a Linux VM, where published ports
    // bind to that VM's loopback rather than Windows loopback.
    function engineShell(script, inherit = false, extraEnv = {}) {
        const encoded = Buffer.from(script, 'utf8').toString('base64');
        const command = `echo ${encoded} | base64 -d | bash`;
        const spawnEnv = { ...ctx.env, ...extraEnv };
        return spawnSync('wsl', ['-d', ENGINE_DISTRO, '--', 'bash', '-lc', command], {
            cwd: ctx.root,
            stdio: inherit ? 'inherit' : undefined,
            encoding: inherit ? undefined : 'utf8',
            env: spawnEnv,
        });
    }

    function dockerAvailable() {
        return output('docker', ['info', '--format', '{{.ServerVersion}}']).status === 0;
    }

    function composeInEngine(composeAction) {
        const result = engineShell(
            `cd '${ctx.engineRoot}' && docker compose -f deploy/docker-compose.yml ${composeAction}`,
            true,
        );
        if (result.error) throw new Error('engine host: ' + result.error.message);
        if (result.status !== 0) process.exit(result.status ?? 1);
    }

    return { shQuote, output, run, hasTool, engineShell, dockerAvailable, composeInEngine };
}
