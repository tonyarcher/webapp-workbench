// Install binary security scanners (gitleaks, osv-scanner) for CI verify.
// Usage: node scripts/install-linters.mjs <tool-dir>
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const EXECUTABLE_MODE = 0o755;
const SPECIAL_CHARS = /[.+^$()|[\]\\{}]/g;
const dir = process.argv[2];
if (!dir) throw new Error('usage: node scripts/install-linters.mjs <tool-dir>');
mkdirSync(dir, { recursive: true });

/** Resolve the newest release asset URL for a glob pattern via the GitHub API. */
function latestAsset(repo, pattern) {
    const api = spawnSync(
        'curl',
        [
            '-fsSL',
            '-H',
            'Accept: application/vnd.github+json',
            'https://api.github.com/repos/' + repo + '/releases/latest',
        ],
        { encoding: 'utf8' },
    );
    if (api.status !== 0) throw new Error('could not query releases for ' + repo);
    const release = JSON.parse(api.stdout);
    const asset = (release.assets || []).find((item) => matchGlob(pattern, item.name));
    if (!asset) throw new Error('no asset matching ' + pattern + ' in ' + repo);
    return asset.browser_download_url;
}

function matchGlob(pattern, name) {
    const regex = '^' + pattern.replace(SPECIAL_CHARS, '\\$&').replace(/\*/g, '.*') + '$';
    return new RegExp(regex, 'i').test(name);
}

function download(url, dest) {
    const result = spawnSync('curl', ['-fsSL', '-o', dest, url], { stdio: 'inherit' });
    if (result.status !== 0) throw new Error('download failed: ' + url);
}

const gitleaks = join(dir, 'gitleaks');
if (!existsSync(gitleaks)) {
    const archive = join(dir, 'gitleaks.tar.gz');
    download(latestAsset('gitleaks/gitleaks', 'gitleaks_*_linux_x64.tar.gz'), archive);
    const extract = spawnSync('tar', ['-xzf', archive, '-C', dir, 'gitleaks'], { stdio: 'inherit' });
    rmSync(archive, { force: true });
    if (extract.status !== 0) throw new Error('gitleaks extract failed');
    chmodSync(gitleaks, EXECUTABLE_MODE);
}

const osv = join(dir, 'osv-scanner');
if (!existsSync(osv)) {
    download(latestAsset('google/osv-scanner', 'osv-scanner_linux_amd64'), osv);
    chmodSync(osv, EXECUTABLE_MODE);
}
console.log('installed linters in ' + dir);
