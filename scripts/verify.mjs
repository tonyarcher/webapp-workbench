// Verification driver: Biome, Blood check/lint/test, policy checker, typecheck, security scans.
// Usage: bun scripts/verify.mjs [--changed] [--fix] [--strict] [--module=<path,...>]
//   --changed: scope checks to files changed vs HEAD (plus untracked files)
//   --module:  scope to comma-separated paths (intersected with --changed if both)
//   --fix:     write formatting fixes instead of only checking
//   --strict:  fail when a required scanner is missing
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const changed = args.includes('--changed');
const fix = args.includes('--fix');
const strict = args.includes('--strict');
const moduleArg = args.find((item) => item.startsWith('--module='))?.slice('--module='.length);
const modules = moduleArg
    ? moduleArg
          .split(',')
          .map((item) => item.trim())
          .filter(Boolean)
    : [];

function run(command, commandArgs, cwd = root) {
    const result = spawnSync(command, commandArgs, { cwd, stdio: 'inherit' });
    if (result.status !== 0) process.exit(result.status ?? 1);
    return true;
}

function hasTool(name) {
    return spawnSync(name, ['--version'], { stdio: 'ignore' }).status === 0;
}

function changedFiles() {
    const tracked = spawnSync('git', ['diff', '--name-only', 'HEAD'], { cwd: root, encoding: 'utf8' }).stdout;
    const untracked = spawnSync('git', ['ls-files', '--others', '--exclude-standard'], {
        cwd: root,
        encoding: 'utf8',
    }).stdout;
    return [...new Set([...tracked.split('\n'), ...untracked.split('\n')].filter(Boolean))];
}

function listFiles(dir) {
    const out = [];
    const stack = [dir];
    while (stack.length) {
        const current = stack.pop();
        for (const entry of spawnSync('git', ['ls-files', current], { cwd: root, encoding: 'utf8' })
            .stdout.split('\n')
            .filter(Boolean)) {
            out.push(entry);
        }
    }
    return out;
}

let scope = [];
if (changed) scope = changedFiles();
if (modules.length) {
    const moduleFiles = modules.flatMap((dir) => listFiles(dir));
    scope = changed ? scope.filter((file) => moduleFiles.includes(file)) : moduleFiles;
}

// 1. Format (Biome) — full repo or scoped paths.
const formatArgs = fix ? ['format', '--write'] : ['format'];
if (scope.length) {
    const targets = scope.filter((file) => /\.(ts|tsx|js|mjs|json|css)$/.test(file) && existsSync(resolve(root, file)));
    if (targets.length) run('bunx', ['biome', ...formatArgs, ...targets]);
} else {
    run('bunx', ['biome', ...formatArgs, '.']);
}

// 2. Blood check/lint/test and the repo's own Blood policy checker.
// The policy checker is built from tools/blood-policy; its binary is gitignored.
const POLICY_CHECKER = join(root, 'tools', 'blood-policy', 'build', 'blood-policy-check');
function buildBloodPolicyChecker() {
    const out = spawnSync('blood', ['build', '-o', 'build/blood-policy-check'], {
        cwd: join(root, 'tools', 'blood-policy'),
        stdio: 'inherit',
    });
    if (out.error) throw new Error('blood-policy build: ' + out.error.message);
    if (out.status !== 0) process.exit(out.status ?? 1);
}
if (hasTool('blood')) {
    for (const verb of ['check', 'lint', 'test']) run('blood', [verb], join(root, 'apps'));
    buildBloodPolicyChecker();
    run(process.platform === 'win32' ? POLICY_CHECKER + '.exe' : POLICY_CHECKER, ['apps', 'blood-policy.json']);
}

// 3. TypeScript typecheck when JS files are in scope.
if (!scope.length || scope.some((file) => /\.(ts|tsx)$/.test(file))) {
    run('bun', ['run', 'typecheck']);
}

// 4. Security scanners (strict requires them to be present).
for (const tool of ['gitleaks', 'osv-scanner']) {
    if (hasTool(tool)) {
        run(tool, tool === 'gitleaks' ? ['detect'] : ['-r', '.']);
    } else if (strict) {
        throw new Error('strict: ' + tool + ' not found on PATH');
    }
}

run('git', ['diff', '--check']);
console.log('verify passed' + (scope.length ? ` (${scope.length} scoped paths)` : ''));
