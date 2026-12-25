#!/usr/bin/env node
// Idempotent Gitea -> Forgejo repository migration via the Forgejo API.
// Usage: node tools/migrate-gitea-to-forgejo.mjs [options]
//   --source <url>        Gitea base URL, e.g. https://host/git/ (default GITEA_SOURCE_URL)
//   --target <url>        Forgejo base URL, e.g. http://127.0.0.1:3001 (default FORGEJO_TARGET_URL)
//   --source-token <tok>  Gitea admin token (default GITEA_ADMIN_TOKEN)
//   --target-token <tok>  Forgejo admin token (default FORGEJO_ADMIN_TOKEN)
//   --apply               Perform the migration (default is a dry run)
// Required env when flags are omitted: GITEA_ADMIN_TOKEN, FORGEJO_ADMIN_TOKEN.
// Never logs tokens or .env values.

const PAGE_LIMIT = 50;
const ERROR_BODY_CHARS = 300;

function arg(name, fallback = '') {
    const idx = process.argv.indexOf(name);
    return idx >= 0 ? (process.argv[idx + 1] ?? '') : fallback;
}

const source = arg('--source', process.env['GITEA_SOURCE_URL'] ?? '').replace(/\/$/, '');
const target = arg('--target', process.env['FORGEJO_TARGET_URL'] ?? '').replace(/\/$/, '');
const sourceToken = arg('--source-token', process.env['GITEA_ADMIN_TOKEN'] ?? '');
const targetToken = arg('--target-token', process.env['FORGEJO_ADMIN_TOKEN'] ?? '');
const apply = process.argv.includes('--apply');

if (!source || !target || !sourceToken || !targetToken) {
    console.error('error: source, target, and both admin tokens are required');
    process.exit(2);
}

async function getJson(url, token) {
    const res = await fetch(url, {
        headers: { Authorization: 'token ' + token, Accept: 'application/json' },
    });
    if (!res.ok) throw new Error('GET ' + new URL(url).pathname + ' failed: ' + res.status);
    return res.json();
}

async function allPages(base, path, token) {
    const out = [];
    for (let page = 1; ; page += 1) {
        const rows = await getJson(base + path + '?limit=' + PAGE_LIMIT + '&page=' + page, token);
        if (!Array.isArray(rows) || rows.length === 0) break;
        out.push(...rows);
        if (rows.length < PAGE_LIMIT) break;
    }
    return out;
}

try {
    const [sourceRepos, targetRepos, targetUsers, targetOrgs] = await Promise.all([
        allPages(source, '/api/v1/admin/repos', sourceToken),
        allPages(target, '/api/v1/admin/repos', targetToken),
        allPages(target, '/api/v1/admin/users', targetToken),
        allPages(target, '/api/v1/orgs', targetToken),
    ]);
    const existing = new Set(targetRepos.map((r) => r.full_name?.toLowerCase()).filter(Boolean));
    const owners = new Set(
        [...targetUsers.map((u) => u.login), ...targetOrgs.map((o) => o.name ?? o.login)]
            .filter(Boolean)
            .map((name) => String(name).toLowerCase()),
    );
    const pending = sourceRepos.filter((repo) => repo.full_name && !existing.has(repo.full_name.toLowerCase()));
    const missingOwners = [...new Set(pending.map((repo) => repo.owner?.login).filter(Boolean))].filter(
        (login) => !owners.has(String(login).toLowerCase()),
    );
    if (missingOwners.length) {
        console.error('error: missing target owners/orgs: ' + missingOwners.join(', '));
        console.error('create them on Forgejo before migrating (see deploy/docs/forgejo-migration.md)');
        process.exit(1);
    }
    let migrated = 0;
    for (const repo of pending) {
        const fullName = repo.full_name;
        if (!fullName || !repo.owner?.login || !repo.name) continue;
        console.log((apply ? 'migrating ' : 'would migrate ') + fullName);
        if (!apply) continue;
        const res = await fetch(target + '/api/v1/repos/migrate', {
            method: 'POST',
            headers: {
                Authorization: 'token ' + targetToken,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                service: 'gitea',
                clone_addr: source + '/' + fullName + '.git',
                auth_token: sourceToken,
                repo_owner: repo.owner.login,
                repo_name: repo.name,
                private: repo.private === true,
                issues: true,
                labels: true,
                milestones: true,
                pull_requests: true,
                releases: true,
                wiki: true,
                lfs: true,
                mirror: false,
            }),
        });
        if (!res.ok) {
            const body = await res.text();
            throw new Error('migrate ' + fullName + ' failed: ' + res.status + ' ' + body.slice(0, ERROR_BODY_CHARS));
        }
        migrated += 1;
    }
    console.log(
        'source=' +
            sourceRepos.length +
            ' existing=' +
            (sourceRepos.length - pending.length) +
            ' migrated=' +
            migrated +
            ' apply=' +
            apply,
    );
} catch (err) {
    console.error('error: ' + (err instanceof Error ? err.message : String(err)));
    process.exit(1);
}
