// Shared deploy context: repo root, apps.json catalog, and env merged from deploy/.env.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export function createContext() {
    const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
    const catalog = JSON.parse(readFileSync(join(root, 'apps.json'), 'utf8'));
    const env = { ...process.env };
    const envFile = join(root, 'deploy', '.env');
    if (existsSync(envFile)) {
        for (const line of readFileSync(envFile, 'utf8').split('\n')) {
            const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
            if (match && env[match[1]] === undefined) env[match[1]] = match[2].replace(/^["']|["']$/g, '');
        }
    }
    const args = process.argv.slice(2);
    return {
        root,
        catalog,
        env,
        args,
        down: args.includes('--down'),
        status: args.includes('--status'),
        confPath: join(root, 'deploy', 'nginx', 'default.conf'),
        engineRoot: root.replace(/\\/g, '/').replace(/^([A-Za-z]):/, (_, drive) => '/mnt/' + drive.toLowerCase()),
    };
}
