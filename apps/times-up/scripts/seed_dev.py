#!/usr/bin/env python3
"""Seed local dev data for Times Up.

Dev/local only. Idempotent (ON CONFLICT DO NOTHING / upserts where safe).

Usage:
  # with local docker stack running and deploy/.env present
  python apps/times-up/scripts/seed_dev.py

  # or point at a DB directly
  DATABASE_URL=postgres://... python apps/times-up/scripts/seed_dev.py

Notes:
  - Prefers docker compose exec postgres psql when DATABASE_URL is not set.
  - Creates a local dev user (subject local:dev-seed), a folder, 2 feeds,
    subscriptions, and a few sample articles.
  - Safe to re-run; does not delete data.
"""

from __future__ import annotations

import hashlib
import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
COMPOSE = ROOT / "deploy" / "docker-compose.yml"

DEV_SUBJECT = "local:dev-seed"
DEV_LABEL = "dev-seed"


def article_id(feed_id: str, guid: str) -> str:
    return hashlib.sha256(f"{feed_id}\n{guid}".encode()).hexdigest()


def sql() -> str:
    # Fixed UUIDs for idempotency.
    user_id = "00000000-0000-0000-0000-000000000001"
    folder_id = "00000000-0000-0000-0000-000000000010"
    feed_a = "00000000-0000-0000-0000-000000000101"
    feed_b = "00000000-0000-0000-0000-000000000102"
    a1 = article_id(feed_a, "seed-a1")
    a2 = article_id(feed_a, "seed-a2")
    b1 = article_id(feed_b, "seed-b1")
    return f"""
BEGIN;

INSERT INTO users (id, subject, label, username)
VALUES ('{user_id}', '{DEV_SUBJECT}', '{DEV_LABEL}', '{DEV_LABEL}')
ON CONFLICT (subject) DO UPDATE
SET label = EXCLUDED.label, username = EXCLUDED.username;

INSERT INTO folders (id, user_id, title, sort_order)
VALUES ('{folder_id}', '{user_id}', 'Dev Seed', 0)
ON CONFLICT (user_id, title) DO NOTHING;

INSERT INTO feeds (id, xml_url, site_url, title)
VALUES
  (
    '{feed_a}',
    'https://example.com/dev-seed-a.xml',
    'https://example.com/a',
    'Dev Seed Feed A'
  ),
  (
    '{feed_b}',
    'https://example.com/dev-seed-b.xml',
    'https://example.com/b',
    'Dev Seed Feed B'
  )
ON CONFLICT (xml_url) DO UPDATE
SET title = EXCLUDED.title, site_url = EXCLUDED.site_url;

INSERT INTO subscriptions (user_id, feed_id)
VALUES ('{user_id}', '{feed_a}'), ('{user_id}', '{feed_b}')
ON CONFLICT DO NOTHING;

INSERT INTO folder_feeds (folder_id, feed_id)
SELECT '{folder_id}', f.id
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
    '{a1}', '{feed_a}', 'seed-a1',
    'Seed: Alerts and routines overview',
    'https://example.com/a/1', 'example.com/a/1', 'example.com', 'Dev',
    'Sample article for local dev.', 'Sample article for local dev.',
    now() - interval '1 hour', now(), 0, 0, 0
  ),
  (
    '{a2}', '{feed_a}', 'seed-a2',
    'Seed: Focus session practice',
    'https://example.com/a/2', 'example.com/a/2', 'example.com', 'Dev',
    'Another sample article.', 'Another sample article.',
    now() - interval '2 hours', now(), 0, 0, 0
  ),
  (
    '{b1}', '{feed_b}', 'seed-b1',
    'Seed: Stats and trends',
    'https://example.com/b/1', 'example.com/b/1', 'example.com', 'Dev',
    'Stats sample article.', 'Stats sample article.',
    now() - interval '3 hours', now(), 0, 0, 0
  )
ON CONFLICT (id) DO NOTHING;

COMMIT;
""".strip()


def run_psql_via_docker(statement: str) -> int:
    cmd = [
        "docker",
        "compose",
        "-f",
        str(COMPOSE),
        "exec",
        "-T",
        "postgres",
        "psql",
        "-U",
        os.environ.get("POSTGRES_USER", "rss"),
        "-d",
        os.environ.get("POSTGRES_DB", "times_up"),
        "-v",
        "ON_ERROR_STOP=1",
    ]
    return subprocess.run(cmd, input=statement, text=True, check=False).returncode


def main() -> int:
    db_url = os.environ.get("DATABASE_URL")
    statement = sql()
    if db_url:
        try:
            return subprocess.run(
                ["psql", db_url, "-v", "ON_ERROR_STOP=1"],
                input=statement,
                text=True,
                check=False,
            ).returncode
        except FileNotFoundError:
            print(
                "psql not found; unset DATABASE_URL to use docker compose exec",
                file=sys.stderr,
            )
            return 2
    if not COMPOSE.exists():
        print(f"compose file not found: {COMPOSE}", file=sys.stderr)
        return 2
    rc = run_psql_via_docker(statement)
    if rc == 0:
        print("seeded dev data (local:dev-seed, Dev Seed folder, 2 feeds, 3 articles)")
    return rc


if __name__ == "__main__":
    raise SystemExit(main())
