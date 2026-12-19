#!/usr/bin/env node
/**
 * Seed local dev data for Times Up.
 *
 * Dev/local only. Idempotent (ON CONFLICT DO NOTHING / upserts where safe).
 *
 * Usage:
 *   # with local docker stack running and deploy/.env present
 *   node apps/times-up/scripts/seed_dev.ts
 *
 *   # or point at a DB directly
 *   DATABASE_URL=postgres://... node apps/times-up/scripts/seed_dev.ts
 *
 * Notes:
 *   - Prefers docker compose exec postgres psql when DATABASE_URL is not set.
 *   - Creates a local dev user (subject local:dev-seed), a folder, 2 feeds,
 *     subscriptions, and a few sample articles.
 *   - Safe to re-run; does not delete data.
 */

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const REPO = path.dirname(path.dirname(path.dirname(fileURLToPath(new URL('.', import.meta.url)))));
const COMPOSE = path.join(REPO, 'deploy', 'docker-compose.yml');

const DEV_SUBJECT = 'local:dev-seed';
const DEV_LABEL = 'dev-seed';
const EXIT_OK = 0;
const EXIT_FAILED = 1;
const EXIT_UNAVAILABLE = 2;
const ON_ERROR_STOP = 'ON_ERROR_STOP=1';

function articleId(feedId: string, guid: string): string {
    const digest = createHash('sha256').update(`${feedId}\n${guid}`).digest('hex');
    return digest;
}

function sql(): string {
    // Fixed UUIDs for idempotency.
    const userId = '00000000-0000-0000-0000-000000000001';
    const folderId = '00000000-0000-0000-0000-000000000010';
    const feedA = '00000000-0000-0000-0000-000000000101';
    const feedB = '00000000-0000-0000-0000-000000000102';
    const a1 = articleId(feedA, 'seed-a1');
    const a2 = articleId(feedA, 'seed-a2');
    const b1 = articleId(feedB, 'seed-b1');
    const statement = `
BEGIN;

INSERT INTO users (id, subject, label, username)
VALUES ('${userId}', '${DEV_SUBJECT}', '${DEV_LABEL}', '${DEV_LABEL}')
ON CONFLICT (subject) DO UPDATE
SET label = EXCLUDED.label, username = EXCLUDED.username;

INSERT INTO folders (id, user_id, title, sort_order)
VALUES ('${folderId}', '${userId}', 'Dev Seed', 0)
ON CONFLICT (user_id, title) DO NOTHING;

INSERT INTO feeds (id, xml_url, site_url, title)
VALUES
  (
    '${feedA}',
    'https://example.com/dev-seed-a.xml',
    'https://example.com/a',
    'Dev Seed Feed A'
  ),
  (
    '${feedB}',
    'https://example.com/dev-seed-b.xml',
    'https://example.com/b',
    'Dev Seed Feed B'
  )
ON CONFLICT (xml_url) DO UPDATE
SET title = EXCLUDED.title, site_url = EXCLUDED.site_url;

INSERT INTO subscriptions (user_id, feed_id)
VALUES ('${userId}', '${feedA}'), ('${userId}', '${feedB}')
ON CONFLICT DO NOTHING;

INSERT INTO folder_feeds (folder_id, feed_id)
SELECT '${folderId}', f.id
FROM feeds f
WHERE f.xml_url IN (
  'https://example.com/dev-seed-a.xml',
  'https://example.com/dev-seed-b.xml'
)
ON CONFLICT DO NOTHING;

INSERT INTO articles (
  id, feed_id, guid, title, link, norm_link, domain, author,
  summary, excerpt, published_at, fetched_at, popularity, engagement, hot
)
VALUES
  (
    '${a1}', '${feedA}', 'seed-a1',
    'Seed: Alerts and routines overview',
    'https://example.com/a/1', 'example.com/a/1', 'example.com', 'Dev',
    'Sample article for local dev.', 'Sample article for local dev.',
    now() - interval '1 hour', now(), 0, 0, 0
  ),
  (
    '${a2}', '${feedA}', 'seed-a2',
    'Seed: Focus session practice',
    'https://example.com/a/2', 'example.com/a/2', 'example.com', 'Dev',
    'Another sample article.', 'Another sample article.',
    now() - interval '2 hours', now(), 0, 0, 0
  ),
  (
    '${b1}', '${feedB}', 'seed-b1',
    'Seed: Stats and trends',
    'https://example.com/b/1', 'example.com/b/1', 'example.com', 'Dev',
    'Stats sample article.', 'Stats sample article.',
    now() - interval '3 hours', now(), 0, 0, 0
  )
ON CONFLICT (id) DO NOTHING;

COMMIT;
`.trim();
    return statement;
}

function runPsqlViaDocker(statement: string): number {
    const user = process.env.POSTGRES_USER ?? 'rss';
    const database = process.env.POSTGRES_DB ?? 'times_up';
    const result = spawnSync(
        'docker',
        ['compose', '-f', COMPOSE, 'exec', '-T', 'postgres', 'psql', '-U', user, '-d', database, '-v', ON_ERROR_STOP],
        { input: statement, encoding: 'utf8' },
    );
    if (result.error) {
        console.error(result.error.message);
        return EXIT_UNAVAILABLE;
    }
    return result.status ?? EXIT_FAILED;
}

function main(): number {
    const dbUrl = process.env.DATABASE_URL;
    const statement = sql();
    if (dbUrl) {
        const result = spawnSync('psql', [dbUrl, '-v', ON_ERROR_STOP], {
            input: statement,
            encoding: 'utf8',
        });
        if (result.error) {
            console.error('psql not found; unset DATABASE_URL to use docker compose exec');
            return EXIT_UNAVAILABLE;
        }
        return result.status ?? EXIT_FAILED;
    }
    if (!existsSync(COMPOSE)) {
        console.error(`compose file not found: ${COMPOSE}`);
        return EXIT_UNAVAILABLE;
    }
    const code = runPsqlViaDocker(statement);
    if (code === EXIT_OK) {
        console.log('seeded dev data (local:dev-seed, Dev Seed folder, 2 feeds, 3 articles)');
    }
    return code;
}

process.exit(main());
